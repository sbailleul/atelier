//! `POST /api/snapshots` et `GET /api/snapshots/{snapshotId}`
//! ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md)).
//!
//! Création, dans cet ordre : validation, analyse en attente (`analysis_expired`), lien déjà
//! créé (`200`, sans compter), débit du client, place, écriture.
//!
//! La lecture rend le document si les dépôts constatés publics à l'analyse le sont toujours
//! ([`super::visibility`]) ; sinon elle répond comme pour un lien inconnu.

use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::{Path, Request, State};
use axum::http::request::Parts;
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
use crate::snapshot::{Created, Full, Limits, SnapshotId, Store, StoreError, Usage};

/// Part du volume ou du nombre d'instantanés à partir de laquelle le journal avertit.
const FILL_WARNING_PERCENT: u64 = 80;
/// Au plus un avertissement de remplissage par heure et par processus, en plus de celui de la
/// purge horaire.
const FILL_ALERT_EVERY: Duration = Duration::from_secs(60 * 60);

fn percent(used: u64, max: u64) -> u64 {
    if max == 0 {
        return 100;
    }
    (used.saturating_mul(100) / max).min(100)
}

/// Le texte de l'avertissement de remplissage, ou rien si le stockage est loin du plafond.
/// `refused` : une création vient d'être refusée faute de place. Le texte ne contient ni
/// identifiant, ni chemin, ni nom de dépôt.
pub(super) fn fill_warning(usage: Usage, limits: Limits, refused: bool) -> Option<String> {
    let volume = percent(usage.bytes, limits.max_total_bytes);
    let count = percent(
        u64::try_from(usage.snapshots).unwrap_or(u64::MAX),
        u64::try_from(limits.max_snapshots).unwrap_or(u64::MAX),
    );
    if !refused && volume.max(count) < FILL_WARNING_PERCENT {
        return None;
    }
    let state = if refused {
        "full, a new link was refused"
    } else {
        "nearly full, new links are refused once it is"
    };
    Some(format!(
        "warning: snapshot storage is {state} (volume {volume}%, count {count}%)"
    ))
}

/// Espace les avertissements de remplissage émis à la création.
#[derive(Default)]
pub(super) struct FillAlert {
    last: Mutex<Option<Instant>>,
}

impl FillAlert {
    /// Vrai, et le retient, si aucun avertissement n'a été émis depuis une heure.
    fn due(&self, now: Instant) -> bool {
        let mut last = self.last.lock().unwrap_or_else(PoisonError::into_inner);
        if last.is_some_and(|at| now.saturating_duration_since(at) < FILL_ALERT_EVERY) {
            return false;
        }
        *last = Some(now);
        true
    }
}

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
/// place disponible, écriture. **Le débit est donc consommé même si le stockage est plein** :
/// un `503 snapshot_storage_full` coûte au client un jeton de chaque compteur (court terme,
/// liens et volume sur 24 h), et réessayer plus tôt que prévu l'épuise sans rien créer.
/// Quand plusieurs compteurs refusent, `Retry-After` donne la plus longue de leurs attentes.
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
                de 3 ; sur 24 h, 20 liens et 5 Mio). `Retry-After`, qui peut valoir des heures, est la\n\
                plus longue des attentes des compteurs qui refusent.",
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
                `Retry-After` : aucune échéance n'est connue. Les liens existants restent lisibles.\n\
                Les jetons de débit du client sont déjà consommés.",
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
    let alert = Arc::clone(&service.fill_alert);
    let written = blocking(move || {
        let repositories: &[PublicRepository] = &pending.repositories;
        let result = store.create(&pending.document, repositories);
        let refused = matches!(result, Err(StoreError::Full(_)));
        if let Some(warning) = fill_warning(store.usage(), store.limits(), refused)
            && alert.due(Instant::now())
        {
            eprintln!("{warning}");
        }
        result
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
///
/// Le document n'est rendu que si tous les dépôts que l'analyse a constatés publics le sont
/// encore, avec le même identifiant numérique GitHub, d'après un constat de 15 minutes au plus ;
/// sinon le back interroge GitHub (20 s au plus : l'appelant accorde 30 s). Un dépôt devenu
/// privé, supprimé ou recréé masque le lien entier : `404 snapshot_not_found`, identique à celui
/// d'un lien inconnu. Le lien reste sur le disque et réapparaît au plus 15 minutes après que le
/// même dépôt redevient public, avant son échéance.
///
/// Quand GitHub ne permet pas de conclure (quota, panne, délai, budget de vérification épuisé,
/// trop de vérifications en cours), le document n'est pas rendu : `503 snapshot_unavailable`.
/// Pendant une panne de GitHub, les liens non vérifiés depuis 15 minutes sont donc illisibles ;
/// leur échéance court. Un « non public » déjà constaté l'emporte sur le `503`.
///
/// Ordre de traitement : forme de l'identifiant, fichier et échéance, constats en cache, débit
/// du client, place, appels à GitHub. Une lecture entièrement servie par les constats en cache
/// ne compte pas dans le débit du client ; un identifiant inconnu ne coûte aucun appel à GitHub.
#[utoipa::path(
    get,
    path = "/api/snapshots/{snapshotId}",
    params(
        (
            "snapshotId" = AnalysisId,
            Path,
            description = "Toute valeur d'une autre forme reçoit `snapshot_not_found`, sans accès\n\
                au stockage."
        ),
        (
            "X-Client-IP" = Option<String>,
            Header,
            nullable = false,
            max_length = 45,
            description = "Adresse du visiteur, posée par le serveur du front et utilisée pour\n\
                la limite des lectures qui demandent une vérification à GitHub. Ignorée sauf si\n\
                le back est configuré pour s'y fier."
        )
    ),
    responses(
        (
            status = 200,
            description = "Le document enregistré, inchangé. `Cache-Control: no-store`.",
            headers(("Cache-Control" = String, description = "Toujours `no-store`")),
            body = Snapshot<'static>
        ),
        (
            status = 404,
            description = "`snapshot_not_found` : lien inconnu, expiré ou retiré, partage non\n\
                configuré, ou dépôt qui n'est plus public. Réponse identique dans tous les cas ;\n\
                le lien peut réapparaître si le dépôt redevient public avant l'échéance.",
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 429,
            description = "`rate_limited` : trop de lectures de ce client ayant demandé une\n\
                vérification auprès de GitHub (30 par heure, rafale de 10)",
            headers(("Retry-After")),
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 500,
            description = "`internal_error` : instantané illisible",
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 503,
            description = "`snapshot_unavailable` : impossible de vérifier pour l'instant que les\n\
                dépôts sont publics (quota ou panne de GitHub, budget de vérification, délai, trop\n\
                de vérifications en cours). Le lien existe toujours : réessayer plus tard.",
            headers(("Retry-After")),
            body = super::problem::Body,
            content_type = "application/problem+json"
        ),
    )
)]
pub(crate) async fn read_snapshot<P: Provider>(
    State(service): State<Arc<Service<P>>>,
    Path(id): Path<String>,
    parts: Parts,
) -> Response {
    let client = client_of(&service.config, &parts);
    read(&service, &id, client)
        .await
        .unwrap_or_else(IntoResponse::into_response)
}

async fn read<P: Provider>(
    service: &Service<P>,
    raw: &str,
    client: std::net::IpAddr,
) -> Result<Response, Problem> {
    // Toute autre forme est inconnue, sans toucher au stockage.
    let id = SnapshotId::parse(raw).ok_or(Problem::SnapshotNotFound)?;
    let store: Arc<Store> = service
        .store
        .as_ref()
        .map(Arc::clone)
        .ok_or(Problem::SnapshotNotFound)?;
    let snapshot = blocking(move || store.read(id))
        .await?
        .map_err(|error| {
            // Ni l'identifiant ni le chemin ne sont dans le message.
            eprintln!("cannot read a snapshot: {error}");
            Problem::Internal
        })?
        .ok_or(Problem::SnapshotNotFound)?;
    // Même réponse qu'un lien inconnu : rien ne dit qu'un dépôt a changé.
    if !service
        .verifier
        .is_public(&service.provider, client, &snapshot.repositories)
        .await?
    {
        return Err(Problem::SnapshotNotFound);
    }
    let body = blocking(move || {
        serde_json::to_vec(&Snapshot {
            id: id.to_hex(),
            created_at: snapshot.created_at,
            expires_at: snapshot.expires_at,
            graph: &snapshot.graph,
        })
    })
    .await?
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

#[cfg(test)]
mod tests {
    use super::*;

    const MIB: u64 = 1024 * 1024;

    fn limits() -> Limits {
        Limits {
            max_total_bytes: 100 * MIB,
            max_snapshots: 1_000,
        }
    }

    fn usage(snapshots: usize, bytes: u64) -> Usage {
        Usage { snapshots, bytes }
    }

    #[test]
    fn storage_far_from_the_ceiling_says_nothing() {
        assert_eq!(fill_warning(usage(0, 0), limits(), false), None);
        assert_eq!(fill_warning(usage(799, 79 * MIB), limits(), false), None);
    }

    #[test]
    fn storage_near_the_ceiling_warns_by_volume_or_by_count() {
        let by_volume = fill_warning(usage(10, 80 * MIB), limits(), false).unwrap();
        assert!(by_volume.contains("nearly full"), "{by_volume}");
        assert!(by_volume.contains("volume 80%"), "{by_volume}");
        let by_count = fill_warning(usage(950, MIB), limits(), false).unwrap();
        assert!(by_count.contains("count 95%"), "{by_count}");
    }

    #[test]
    fn a_refused_creation_always_warns_and_a_degenerate_ceiling_counts_as_full() {
        let refused = fill_warning(usage(1, MIB), limits(), true).unwrap();
        assert!(refused.contains("a new link was refused"), "{refused}");
        let none = Limits {
            max_total_bytes: 0,
            max_snapshots: 0,
        };
        let text = fill_warning(usage(0, 0), none, false).unwrap();
        assert!(text.contains("volume 100%"), "{text}");
        // Au-delà du plafond (fichiers déposés à la main) : jamais plus de 100 %.
        let over = fill_warning(usage(5_000, 500 * MIB), limits(), false).unwrap();
        assert!(
            over.contains("volume 100%") && over.contains("count 100%"),
            "{over}"
        );
    }

    #[test]
    fn the_warning_carries_no_identifier_and_no_path() {
        let text = fill_warning(usage(900, 90 * MIB), limits(), true).unwrap();
        assert!(text.is_ascii());
        assert!(!text.contains('/') && !text.contains(".json"), "{text}");
    }

    #[test]
    fn the_alert_is_spaced_by_an_hour() {
        let alert = FillAlert::default();
        let start = Instant::now();
        assert!(alert.due(start));
        assert!(!alert.due(start + Duration::from_secs(59 * 60)));
        assert!(alert.due(start + FILL_ALERT_EVERY));
        assert!(!alert.due(start + FILL_ALERT_EVERY + Duration::from_secs(1)));
    }
}
