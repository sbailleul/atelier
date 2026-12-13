//! `POST /api/snapshots` et `GET /api/snapshots/{snapshotId}`
//! ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md)).
//!
//! Création, dans cet ordre : validation, analyse en attente (`analysis_expired`), lien déjà
//! créé (`200`, sans compter), débit du client, place, écriture. La lecture ne contrôle pas
//! encore que les dépôts sont toujours publics : cette vérification est la PR suivante, et rien
//! ne doit être mis en ligne avant elle.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, Request, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use time::OffsetDateTime;
use utoipa::ToSchema;

use super::problem::Problem;
use super::reserve::{AnalysisId, PendingAnalysis};
use super::{Provider, Service, client_of, read_json};
use crate::github::PublicRepository;
use crate::graph::Graph;
use crate::snapshot::{Created, Full, SnapshotId, Store, StoreError};

#[derive(Deserialize, ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SnapshotRequest {
    /// Référence reçue de `POST /api/analyses`, valable une heure à partir de l'analyse.
    #[schema(value_type = AnalysisId)]
    analysis_id: String,
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
struct SnapshotReference {
    #[schema(value_type = AnalysisId)]
    id: String,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
    /// Création plus 90 jours (ADR 0009). Fixe : ni une consultation ni un nouveau partage ne
    /// la repousse.
    #[serde(with = "time::serde::rfc3339")]
    expires_at: OffsetDateTime,
}

impl SnapshotReference {
    fn new(created: Created) -> Self {
        Self {
            id: created.id.to_hex(),
            created_at: created.created_at,
            expires_at: created.expires_at,
        }
    }
}

/// Créer le lien d'un instantané à partir d'une analyse
///
/// Le client ne fournit jamais le graphe : le back enregistre celui qu'il a gardé pour cet
/// `analysisId`, sans le champ `analysisId` (ADR 0009).
///
/// Redemander le lien d'une même analyse rend le même instantané (`200`), sans consommer de
/// jeton de débit ni changer son échéance. S'il a disparu entre-temps, un nouveau est créé.
///
/// Ordre de traitement : validation, analyse en attente, lien déjà créé, limite de débit,
/// place disponible, écriture.
///
/// L'adresse à partager est `/s/<id>` sur l'origine du front ; l'API ne la construit pas.
#[utoipa::path(
    post,
    path = "/api/snapshots",
    params((
        "X-Client-IP" = Option<String>,
        Header,
        nullable = false,
        max_length = 45,
        description = "Adresse du visiteur, posée par le serveur du front et utilisée pour\n\
            la limite de débit. Ignorée sauf si le back est configuré pour s'y fier."
    )),
    request_body(
        content = SnapshotRequest,
        example = json!({ "analysisId": "0f3a9c1e5b7d42688a0c4e2f9b1d6a37" })
    ),
    responses(
        (
            status = 200,
            description = "Instantané déjà créé pour cette analyse",
            body = SnapshotReference
        ),
        (
            status = 201,
            description = "Instantané créé",
            body = SnapshotReference
        ),
        (
            status = 400,
            description = "`invalid_request` : corps illisible, trop grand (2 Kio) ou mauvais type, champ inconnu, `analysisId` mal formé",
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 404,
            description = "`analysis_expired` : le back n'a plus cette analyse (plus d'une heure,\n\
                évincée, redémarrage), ne l'a jamais eue, ou le partage n'est pas configuré.\n\
                Il faut relancer l'analyse.",
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 429,
            description = "`rate_limited` : trop de liens créés par ce client (10 par heure, rafale\n\
                de 3 ; sur 24 h, 20 liens et 5 Mio). `Retry-After` peut valoir des heures.",
            headers(("Retry-After")),
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 500,
            description = "`internal_error` : écriture impossible",
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 503,
            description = "`snapshot_storage_full` : volume total ou nombre maximal atteint. Sans\n\
                `Retry-After` : aucune échéance n'est connue. Les liens existants restent lisibles.",
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
    )
)]
pub(crate) async fn create_snapshot<P: Provider>(
    State(service): State<Arc<Service<P>>>,
    request: Request,
) -> Response {
    create(service, request)
        .await
        .unwrap_or_else(IntoResponse::into_response)
}

async fn create<P: Provider>(
    service: Arc<Service<P>>,
    request: Request,
) -> Result<Response, Problem> {
    let (parts, body) = request.into_parts();
    let request: SnapshotRequest =
        read_json(&parts.headers, body, service.config.body_timeout).await?;
    let id = AnalysisId::parse(&request.analysis_id).ok_or(Problem::InvalidRequest)?;
    // Sans partage, il n'y a jamais d'analyse en attente.
    let (Some(reserve), Some(store)) = (&service.reserve, &service.store) else {
        return Err(Problem::AnalysisExpired);
    };
    let pending = reserve.get(id).ok_or(Problem::AnalysisExpired)?;
    let store = Arc::clone(store);
    let client = client_of(&service.config, &parts);

    // Détachée, comme l'analyse : si la connexion se ferme après le débit, l'écriture va à son
    // terme et le lien est retenu, sans quoi un nouvel essai en créerait un second.
    let task = tokio::spawn(async move {
        let mut linked = Arc::clone(&pending.linked).lock_owned().await;
        if let Some(created) = *linked
            && blocking(move || store.contains(created.id)).await?
        {
            return Ok((StatusCode::OK, created));
        }
        service
            .creations
            .check(client, pending.document.len())
            .map_err(|retry_after| Problem::RateLimited { retry_after })?;
        let created = write(&service, &pending).await?;
        *linked = Some(created);
        Ok::<_, Problem>((StatusCode::CREATED, created))
    });
    let (status, created) = task.await.map_err(|error| {
        eprintln!("snapshot task failed: {error}");
        Problem::Internal
    })??;
    Ok((status, Json(SnapshotReference::new(created))).into_response())
}

/// Écrit l'instantané : place, puis fichier. Rien n'est évincé si le stockage est plein.
async fn write<P: Provider>(
    service: &Service<P>,
    pending: &Arc<PendingAnalysis>,
) -> Result<Created, Problem> {
    let Some(store) = service.store.as_ref().map(Arc::clone) else {
        return Err(Problem::AnalysisExpired);
    };
    let pending = Arc::clone(pending);
    let written = blocking(move || {
        let repositories: &[PublicRepository] = &pending.repositories;
        store.create(&pending.document, repositories)
    })
    .await?;
    written.map_err(|error| match error {
        StoreError::Full(Full::Volume | Full::Count) => Problem::SnapshotStorageFull,
        // Le message ne porte ni identifiant ni chemin.
        other => {
            eprintln!("cannot write a snapshot: {other}");
            Problem::Internal
        }
    })
}

/// Un accès au disque ou un verrou : hors de l'exécuteur.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, Problem> {
    tokio::task::spawn_blocking(work).await.map_err(|error| {
        eprintln!("snapshot task failed: {error}");
        Problem::Internal
    })
}

/// Un instantané relu : l'enveloppe, et le document tel qu'il a été écrit.
#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
struct Snapshot<'a> {
    #[schema(value_type = AnalysisId)]
    id: String,
    /// Création du lien ; la date de l'analyse est `graph.generatedAt`
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
    /// Création plus 90 jours (ADR 0009). Fixe : ni une consultation ni un nouveau partage ne
    /// la repousse.
    #[serde(with = "time::serde::rfc3339")]
    expires_at: OffsetDateTime,
    /// Le document tel qu'analysé, sans `analysisId`. Un instantané ancien peut contenir des
    /// valeurs retirées depuis des listes ouvertes, ou ne pas avoir les champs ajoutés depuis :
    /// un client le lit quand même.
    #[schema(value_type = Graph)]
    graph: &'a RawValue,
}

/// Lire un instantané
///
/// La lecture ne repousse pas l'échéance (ADR 0009). Le front ne la demande que depuis le
/// navigateur, une fois la page chargée, à chaque ouverture, et ne garde la réponse dans aucun
/// cache.
#[utoipa::path(
    get,
    path = "/api/snapshots/{snapshotId}",
    params((
        "snapshotId" = AnalysisId,
        Path,
        description = "Toute valeur d'une autre forme reçoit `snapshot_not_found`, sans accès\n\
            au stockage."
    )),
    responses(
        (
            status = 200,
            description = "Le document enregistré, inchangé. `Cache-Control: no-store`.",
            headers(("Cache-Control" = String, description = "Toujours `no-store`")),
            body = Snapshot<'static>
        ),
        (
            status = 404,
            description = "`snapshot_not_found` : lien inconnu, expiré ou retiré, ou partage non\n\
                configuré. Réponse identique dans tous les cas.",
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 500,
            description = "`internal_error` : instantané illisible",
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
    )
)]
pub(crate) async fn read_snapshot<P: Provider>(
    State(service): State<Arc<Service<P>>>,
    Path(id): Path<String>,
) -> Response {
    read(&service, &id)
        .await
        .unwrap_or_else(IntoResponse::into_response)
}

async fn read<P: Provider>(service: &Service<P>, raw: &str) -> Result<Response, Problem> {
    // Toute autre forme est inconnue, sans toucher au stockage.
    let id = SnapshotId::parse(raw).ok_or(Problem::SnapshotNotFound)?;
    let store: Arc<Store> = service
        .store
        .as_ref()
        .map(Arc::clone)
        .ok_or(Problem::SnapshotNotFound)?;
    let read = blocking(move || {
        let snapshot = store.read(id)?;
        Ok::<_, StoreError>(snapshot.map(|snapshot| {
            serde_json::to_vec(&Snapshot {
                id: id.to_hex(),
                created_at: snapshot.created_at,
                expires_at: snapshot.expires_at,
                graph: &snapshot.graph,
            })
        }))
    })
    .await?;
    let body = read
        .map_err(|error| {
            // Ni l'identifiant ni le chemin ne sont dans le message.
            eprintln!("cannot read a snapshot: {error}");
            Problem::Internal
        })?
        .ok_or(Problem::SnapshotNotFound)?
        .map_err(|error| {
            eprintln!("cannot serialize a snapshot: {error}");
            Problem::Internal
        })?;
    Ok((
        [
            (
                header::CONTENT_TYPE,
                HeaderValue::from_static("application/json"),
            ),
            (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
        ],
        body,
    )
        .into_response())
}
