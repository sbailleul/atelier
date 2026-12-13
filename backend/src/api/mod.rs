//! `POST /api/analyses` ([ADR 0005](../../../docs/adr/0005-bornes-et-debit.md)).
//!
//! Ordre de traitement : validation de la requête, cache, place d'analyse, limite de débit,
//! analyse. L'analyse tourne dans une tâche détachée de la connexion : fermer celle-ci ne
//! l'interrompt pas.
//!
//! Si le partage est disponible, le résultat est aussi gardé en réserve et la réponse porte un
//! `analysisId` ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md)). Les routes
//! d'instantanés sont dans [`snapshots`].

mod body;
mod config;
mod limit;
mod problem;
mod reserve;
pub(crate) mod snapshots;
#[cfg(test)]
mod tests;
mod visibility;

use std::net::SocketAddr;
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};

use axum::body::{Body, to_bytes};
use axum::extract::{ConnectInfo, Request, State};
use axum::http::{HeaderMap, header};
use axum::response::{IntoResponse, Response};
use moka::sync::Cache;
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use utoipa::ToSchema;

pub use self::config::{
    Config, ConfigError, SnapshotConfig, VerificationConfig, snapshot_dir_from_env,
};
use self::limit::{ClientLimiter, CreationLimiter, client_key};
use self::problem::Problem;
use self::reserve::{AnalysisId, Document, RESERVE_BYTES, Reserve, Ticket};
use self::visibility::Verifier;
use crate::github::{
    GithubApi, GithubClient, GithubSource, RepoName, Repository, UrlError, parse_repository_url,
};
use crate::graph::{Graph, Limits, TruncationCause, analyze};
use crate::snapshot::{Limits as StoreLimits, Store, StoreError};

/// Analyses simultanées ; la suivante reçoit `busy`, sans file d'attente.
const MAX_RUNNING: usize = 4;
/// Corps de la requête entrante.
const MAX_BODY_BYTES: usize = 2 * 1024;
/// Taille du cache des graphes sérialisés.
const RESULTS_BYTES: u64 = 32 * 1024 * 1024;

/// Fournit l'accès au dépôt d'une analyse ; remplacé dans les tests.
pub trait Provider: Send + Sync + 'static {
    type Api: Repository + 'static;

    /// `deadline` est la même que celle du parcours.
    fn for_analysis(&self, deadline: Instant) -> Self::Api;

    /// Accès de la vérification de visibilité d'un instantané. Il ne doit pas s'appuyer sur le
    /// cache de visibilité des analyses : le constat de 15 minutes s'ajouterait à celui de 5.
    /// Par défaut, celui d'une analyse.
    fn for_verification(&self, deadline: Instant) -> Self::Api {
        self.for_analysis(deadline)
    }
}

impl Provider for GithubClient {
    type Api = GithubApi;

    fn for_analysis(&self, deadline: Instant) -> GithubApi {
        GithubClient::for_analysis(self, Some(deadline))
    }

    fn for_verification(&self, deadline: Instant) -> GithubApi {
        GithubClient::for_verification(self, Some(deadline))
    }
}

pub(crate) struct Service<P> {
    provider: P,
    config: Config,
    running: Arc<Semaphore>,
    limiter: ClientLimiter,
    /// Graphes sérialisés par `owner/repo` en minuscules.
    results: Cache<String, Analyzed>,
    /// Absente si le partage n'est pas disponible.
    reserve: Option<Reserve>,
    /// Absent si le partage n'est pas disponible.
    store: Option<Arc<Store>>,
    /// Plafonds de création d'un lien, par client.
    creations: CreationLimiter,
    /// Constats de visibilité à la lecture d'un instantané.
    verifier: Verifier,
    /// Espace l'avertissement de remplissage du stockage.
    fill_alert: Arc<snapshots::FillAlert>,
}

/// Résultat d'une analyse.
#[derive(Clone)]
struct Analyzed {
    /// Document sérialisé, sans `analysisId`.
    document: Document,
    /// Présent si ce résultat peut être partagé.
    ticket: Option<Ticket>,
}

impl<P> Service<P> {
    /// Ouvre le dossier des instantanés s'il est configuré : l'appel est bloquant (il parcourt
    /// le dossier) et se fait au démarrage.
    ///
    /// # Errors
    /// Dossier inutilisable.
    pub(crate) fn new(provider: P, config: Config) -> Result<Self, StoreError> {
        let store = config
            .snapshots
            .as_ref()
            .map(|snapshots| {
                Store::open(
                    &snapshots.dir,
                    StoreLimits::with_total_mib(snapshots.max_total_mib),
                )
                .map(Arc::new)
            })
            .transpose()?;
        if let Some(store) = &store
            && let Some(warning) = snapshots::fill_warning(store.usage(), store.limits(), false)
        {
            eprintln!("{warning}");
        }
        let reserve = store
            .is_some()
            .then(|| Reserve::new(RESERVE_BYTES, config.reserve_ttl));
        let results_ttl = config.results_ttl;
        let verifier = Verifier::new(&config.verification);
        Ok(Self {
            provider,
            config,
            store,
            creations: CreationLimiter::new(),
            verifier,
            fill_alert: Arc::new(snapshots::FillAlert::default()),
            running: Arc::new(Semaphore::new(MAX_RUNNING)),
            limiter: ClientLimiter::new(),
            results: Cache::builder()
                .max_capacity(RESULTS_BYTES)
                .weigher(|key: &String, analyzed: &Analyzed| {
                    // Le poids d'un ticket comprend le document, qu'il partage avec lui.
                    let retained = analyzed.ticket.as_ref().map_or_else(
                        || u32::try_from(analyzed.document.retained()).unwrap_or(u32::MAX),
                        Ticket::weight,
                    );
                    retained.saturating_add(u32::try_from(key.len()).unwrap_or(u32::MAX))
                })
                .time_to_live(results_ttl)
                .build(),
            reserve,
        })
    }

    /// Lance la purge des instantanés échus : à intervalle régulier, hors de l'exécuteur. La
    /// première a eu lieu à l'ouverture du dossier. La tâche s'arrête avec le service.
    pub(crate) fn spawn_purge(&self) -> Option<tokio::task::JoinHandle<()>> {
        let store = Arc::downgrade(self.store.as_ref()?);
        Some(tokio::spawn(purge_every(store, self.config.purge_period)))
    }
}

async fn purge_every(store: Weak<Store>, period: Duration) {
    let mut ticks = tokio::time::interval_at(tokio::time::Instant::now() + period, period);
    ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        ticks.tick().await;
        let Some(store) = store.upgrade() else { return };
        let purged = tokio::task::spawn_blocking(move || {
            let count = store.purge();
            (
                count,
                snapshots::fill_warning(store.usage(), store.limits(), false),
            )
        })
        .await;
        match purged {
            Ok((count, warning)) => {
                if count > 0 {
                    println!("{count} expired snapshot(s) removed");
                }
                // Toutes les heures, à la suite de la purge : la place qu'elle rend est comptée.
                if let Some(warning) = warning {
                    eprintln!("{warning}");
                }
            }
            Err(error) => eprintln!("snapshot purge failed: {error}"),
        }
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AnalysisRequest {
    // Contraintes appliquées par `parse_repository_url`.
    /// Le suffixe `.git` est accepté. Les noms `.` et `..` sont refusés.
    /// Une URL `https` valide vers un autre hôte que `github.com` ou
    /// `www.github.com` reçoit `unsupported_host` ; toute autre valeur
    /// refusée reçoit `invalid_repository_url`.
    #[schema(
        max_length = 200,
        pattern = r"^https://github\.com/[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}/?$"
    )]
    repository_url: String,
}

// Forme de la réponse, pour le contrat seulement : voir `with_analysis_id`.
#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
struct AnalysisResponse {
    #[serde(flatten)]
    graph: Graph,
    /// Dans une réponse de `POST /api/analyses` seulement : référence à donner
    /// à `POST /api/snapshots`, valable une heure à partir de l'analyse.
    /// Absent si ce résultat ne peut pas être partagé (partage non configuré,
    /// ou document de plus de 2 Mio). Jamais présent dans le document d'un
    /// instantané.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<AnalysisId>, nullable = false)]
    analysis_id: Option<String>,
}

/// Analyser les workflows d'un dépôt public
///
/// Réponse synchrone, 30 s au plus après réception de la requête ; l'envoi du
/// corps pouvant prendre jusqu'à 5 s, l'appelant garde une marge au-delà de 35 s.
/// Une référence illisible, un cycle
/// ou une borne atteinte ne font pas échouer l'analyse (ADR 0003 à 0005).
///
/// Une réponse peut venir du cache du serveur (5 minutes, ADR 0005) : elle
/// ne compte ni dans la limite de débit ni dans le quota GitHub, et
/// `generatedAt` donne la date de l'analyse d'origine.
///
/// Fermer la connexion n'interrompt pas l'analyse : elle va à son terme et
/// reste comptée (ADR 0005). Une analyse admise consomme un jeton de débit,
/// même si elle se termine par une erreur.
///
/// La réponse porte un `analysisId` si ce résultat peut être partagé
/// (ADR 0009). Une réponse venue du cache porte le même, encore utilisable.
#[utoipa::path(
    post,
    path = "/api/analyses",
    params((
        "X-Client-IP" = Option<String>,
        Header,
        nullable = false,
        max_length = 45,
        description = "Adresse du visiteur, posée par le serveur du front et utilisée pour\n\
            la limite de débit. Ignorée sauf si le back est configuré pour s'y fier."
    )),
    request_body(
        content = AnalysisRequest,
        example = json!({ "repositoryUrl": "https://github.com/example-org/example-repo" })
    ),
    responses(
        (
            status = 200,
            description = "Graphe complet, ou partiel si `truncated` est vrai ou `summary.missing` non nul",
            body = AnalysisResponse
        ),
        (
            status = 400,
            description = "`invalid_request` (corps illisible, trop grand ou mauvais type), `unsupported_host` ou `invalid_repository_url`",
            body = problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 404,
            description = "`repository_not_found` : dépôt inaccessible. Un dépôt privé, interne ou\n\
                inexistant reçoit exactement la même réponse (ADR 0004).",
            body = problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 422,
            description = "`no_workflows` : aucun fichier YAML dans `.github/workflows`",
            body = problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 429,
            description = "`rate_limited` : limite du client atteinte",
            headers(("Retry-After")),
            body = problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 500,
            description = "`internal_error` : défaillance du service, sans détail interne",
            body = problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 502,
            description = "`provider_access_denied` : GitHub refuse la lecture du dépôt analysé, de sa\n\
                branche par défaut ou de sa liste de workflows (`403` hors quota).\n\
                `provider_error` : réponse inattendue de GitHub, ou jeton du service refusé\n\
                (`401`, qui ne dit rien du dépôt et interrompt l'analyse à tout moment).",
            body = problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 503,
            description = "`provider_quota_exhausted` (quota GitHub atteint avant tout workflow racine) ou `busy` (trop d'analyses en cours)",
            headers(("Retry-After")),
            body = problem::Body,
            content_type = "application/problem+json"
        ),
        (
            status = 504,
            description = "`analysis_timeout` : aucun workflow racine reçu dans le délai, ou délai de secours dépassé (anomalie), même si des workflows ont été reçus",
            body = problem::Body,
            content_type = "application/problem+json"
        ),
    )
)]
pub(crate) async fn create_analysis<P: Provider>(
    State(service): State<Arc<Service<P>>>,
    request: Request,
) -> Response {
    handle(service, request)
        .await
        .unwrap_or_else(IntoResponse::into_response)
}

fn is_json(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|essence| essence.trim().eq_ignore_ascii_case("application/json"))
}

/// Corps JSON d'au plus [`MAX_BODY_BYTES`], reçu en `timeout` au plus ; commun aux routes qui
/// reçoivent un corps.
async fn read_json<T: serde::de::DeserializeOwned>(
    headers: &HeaderMap,
    body: Body,
    timeout: Duration,
) -> Result<T, Problem> {
    if !is_json(headers) {
        return Err(Problem::InvalidRequest);
    }
    let bytes = tokio::time::timeout(timeout, to_bytes(body, MAX_BODY_BYTES))
        .await
        .map_err(|_| Problem::InvalidRequest)?
        .map_err(|_| Problem::InvalidRequest)?;
    serde_json::from_slice(&bytes).map_err(|_| Problem::InvalidRequest)
}

async fn read_repository(
    headers: &HeaderMap,
    body: Body,
    timeout: Duration,
) -> Result<RepoName, Problem> {
    let request: AnalysisRequest = read_json(headers, body, timeout).await?;
    parse_repository_url(&request.repository_url).map_err(|error| match error {
        UrlError::UnsupportedHost => Problem::UnsupportedHost,
        UrlError::Invalid => Problem::InvalidRepositoryUrl,
    })
}

/// Le client qui porte les limites de débit (ADR 0005).
fn client_of(config: &Config, parts: &axum::http::request::Parts) -> std::net::IpAddr {
    let peer = parts
        .extensions
        .get::<ConnectInfo<SocketAddr>>()
        .map(|info| info.0.ip());
    client_key(config.trust_client_ip, &parts.headers, peer)
}

fn graph_response(analyzed: Analyzed) -> Response {
    let body = match analyzed.ticket {
        Some(ticket) => body::with_analysis_id(analyzed.document.bytes(), ticket.id),
        None => Body::from(analyzed.document.bytes().clone()),
    };
    ([(header::CONTENT_TYPE, "application/json")], body).into_response()
}

async fn handle<P: Provider>(
    service: Arc<Service<P>>,
    request: Request,
) -> Result<Response, Problem> {
    let (parts, body) = request.into_parts();
    let repo = read_repository(&parts.headers, body, service.config.body_timeout).await?;
    let key = repo.full().to_ascii_lowercase();
    // Une réponse en cache n'occupe pas de place et ne consomme pas de jeton.
    if let Some(analyzed) = service.results.get(&key) {
        // Son `analysisId` doit rester utilisable : sans cela, relancer après son éviction
        // redonnerait le même identifiant mort.
        if let (Some(reserve), Some(ticket)) = (&service.reserve, &analyzed.ticket) {
            reserve.keep(ticket);
        }
        return Ok(graph_response(analyzed));
    }
    let permit = Arc::clone(&service.running)
        .try_acquire_owned()
        .map_err(|_| Problem::Busy)?;
    let client = client_of(&service.config, &parts);
    service
        .limiter
        .check(client)
        .map_err(|retry_after| Problem::RateLimited { retry_after })?;

    // Détachée : si la connexion se ferme, seule l'attente est abandonnée.
    let task = tokio::spawn(run(service, repo, key, permit));
    let analyzed = task.await.map_err(|error| {
        eprintln!("analysis task failed: {error}");
        Problem::Internal
    })??;
    Ok(graph_response(analyzed))
}

/// Une analyse coupée par le quota ou le délai n'est pas gardée : réessayer doit la relancer.
fn is_cacheable(graph: &Graph) -> bool {
    !graph.truncation_causes.iter().any(|cause| {
        matches!(
            cause,
            TruncationCause::QuotaExhausted | TruncationCause::Timeout
        )
    })
}

async fn run<P: Provider>(
    service: Arc<Service<P>>,
    repo: RepoName,
    key: String,
    // Gardée jusqu'à la fin de l'analyse.
    _permit: OwnedSemaphorePermit,
) -> Result<Analyzed, Problem> {
    let deadline = Instant::now() + service.config.deadline;
    let limits = Limits {
        deadline: Some(deadline),
        ..Limits::default()
    };
    let mut source = GithubSource::new(service.provider.for_analysis(deadline), repo);
    let analysis = analyze(&mut source, &limits, OffsetDateTime::now_utc());
    let graph = tokio::time::timeout(service.config.backstop, analysis)
        .await
        .map_err(|_| Problem::AnalysisTimeout)?
        .map_err(|error| Problem::from_analysis(error, OffsetDateTime::now_utc()))?;
    let document = Document::new(serde_json::to_vec(&graph).map_err(|error| {
        eprintln!("cannot serialize a graph: {error}");
        Problem::Internal
    })?);
    // La réserve garde aussi les graphes que le cache des résultats écarte.
    let ticket = service
        .reserve
        .as_ref()
        .and_then(|reserve| reserve.admit(&document, source.into_public_repositories()));
    let analyzed = Analyzed { document, ticket };
    if is_cacheable(&graph) {
        service.results.insert(key, analyzed.clone());
    }
    Ok(analyzed)
}
