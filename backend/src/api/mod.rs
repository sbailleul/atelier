//! `POST /api/analyses` ([ADR 0005](../../../docs/adr/0005-bornes-et-debit.md)).
//!
//! Ordre de traitement : validation de la requête, cache, place d'analyse, limite de débit,
//! analyse. L'analyse tourne dans une tâche détachée de la connexion : fermer celle-ci ne
//! l'interrompt pas.
//!
//! Si le partage est disponible, le résultat est aussi gardé en réserve et la réponse porte un
//! `analysisId` ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md)).

mod limit;
mod problem;
mod reserve;
#[cfg(test)]
mod tests;

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::{Body, Bytes, to_bytes};
use axum::extract::{ConnectInfo, Request, State};
use axum::http::{HeaderMap, header};
use axum::response::{IntoResponse, Response};
use moka::sync::Cache;
use serde::Deserialize;
use time::OffsetDateTime;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use self::limit::{ClientLimiter, client_key};
use self::problem::Problem;
use self::reserve::{AnalysisId, RESERVE_BYTES, Reserve, Ticket};
use crate::github::{
    GithubApi, GithubClient, GithubSource, RepoName, Repository, UrlError, parse_repository_url,
};
use crate::graph::{Graph, Limits, TruncationCause, analyze};

/// Analyses simultanées ; la suivante reçoit `busy`, sans file d'attente.
const MAX_RUNNING: usize = 4;
/// Corps de la requête entrante.
const MAX_BODY_BYTES: usize = 2 * 1024;
/// Taille du cache des graphes sérialisés.
const RESULTS_BYTES: u64 = 32 * 1024 * 1024;

/// Réglages de la route. Les valeurs par défaut sont celles de l'ADR 0005.
#[derive(Clone, Copy, Debug)]
pub struct Config {
    /// Se fier à `X-Client-IP` : suppose le back injoignable depuis Internet.
    pub trust_client_ip: bool,
    /// Échéance du parcours et du client : un graphe partiel est rendu proprement.
    pub deadline: Duration,
    /// Délai de secours, au-delà duquel la réponse est `analysis_timeout` sans graphe.
    pub backstop: Duration,
    /// Durée d'un résultat en cache, depuis la fin de l'analyse.
    pub results_ttl: Duration,
    /// Temps laissé au client pour envoyer le corps.
    pub body_timeout: Duration,
    /// Partage disponible : les réponses portent un `analysisId`. Le binaire ne l'active pas
    /// tant que la création d'instantané n'existe pas.
    pub sharing: bool,
    /// Durée d'une analyse en attente de partage, depuis sa fin.
    pub reserve_ttl: Duration,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            trust_client_ip: false,
            deadline: Duration::from_secs(29),
            backstop: Duration::from_secs(30),
            results_ttl: Duration::from_secs(5 * 60),
            body_timeout: Duration::from_secs(5),
            sharing: false,
            reserve_ttl: Duration::from_secs(60 * 60),
        }
    }
}

/// Fournit l'accès au dépôt d'une analyse ; remplacé dans les tests.
pub trait Provider: Send + Sync + 'static {
    type Api: Repository + 'static;

    /// `deadline` est la même que celle du parcours.
    fn for_analysis(&self, deadline: Instant) -> Self::Api;
}

impl Provider for GithubClient {
    type Api = GithubApi;

    fn for_analysis(&self, deadline: Instant) -> GithubApi {
        GithubClient::for_analysis(self, Some(deadline))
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
}

/// Résultat d'une analyse.
#[derive(Clone)]
struct Analyzed {
    /// Document sérialisé, sans `analysisId`.
    document: Bytes,
    /// Présent si ce résultat peut être partagé.
    ticket: Option<Ticket>,
}

impl<P> Service<P> {
    pub(crate) fn new(provider: P, config: Config) -> Self {
        Self {
            provider,
            config,
            running: Arc::new(Semaphore::new(MAX_RUNNING)),
            limiter: ClientLimiter::new(),
            results: Cache::builder()
                .max_capacity(RESULTS_BYTES)
                .weigher(|key: &String, analyzed: &Analyzed| {
                    // Le poids d'un ticket comprend le document, qu'il partage avec lui.
                    let retained = analyzed.ticket.as_ref().map_or_else(
                        || u32::try_from(analyzed.document.len()).unwrap_or(u32::MAX),
                        Ticket::weight,
                    );
                    retained.saturating_add(u32::try_from(key.len()).unwrap_or(u32::MAX))
                })
                .time_to_live(config.results_ttl)
                .build(),
            reserve: config
                .sharing
                .then(|| Reserve::new(RESERVE_BYTES, config.reserve_ttl)),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AnalysisRequest {
    repository_url: String,
}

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

async fn read_repository(
    headers: &HeaderMap,
    body: Body,
    timeout: Duration,
) -> Result<RepoName, Problem> {
    if !is_json(headers) {
        return Err(Problem::InvalidRequest);
    }
    let bytes = tokio::time::timeout(timeout, to_bytes(body, MAX_BODY_BYTES))
        .await
        .map_err(|_| Problem::InvalidRequest)?
        .map_err(|_| Problem::InvalidRequest)?;
    let request: AnalysisRequest =
        serde_json::from_slice(&bytes).map_err(|_| Problem::InvalidRequest)?;
    parse_repository_url(&request.repository_url).map_err(|error| match error {
        UrlError::UnsupportedHost => Problem::UnsupportedHost,
        UrlError::Invalid => Problem::InvalidRepositoryUrl,
    })
}

/// Le document gardé n'a pas d'`analysisId` : il est ajouté en tête de la réponse, sans
/// relire ni resérialiser le graphe.
fn with_analysis_id(document: Bytes, id: AnalysisId) -> Bytes {
    // Un `Graph` sérialisé est un objet non vide : une virgule suit toujours le champ ajouté.
    let Some(fields) = document.strip_prefix(b"{") else {
        return document;
    };
    let head = format!(r#"{{"analysisId":"{}","#, id.to_hex());
    Bytes::from([head.as_bytes(), fields].concat())
}

fn graph_response(analyzed: Analyzed) -> Response {
    let body = match analyzed.ticket {
        Some(ticket) => with_analysis_id(analyzed.document, ticket.id),
        None => analyzed.document,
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
    let peer = parts
        .extensions
        .get::<ConnectInfo<SocketAddr>>()
        .map(|info| info.0.ip());
    let client = client_key(service.config.trust_client_ip, &parts.headers, peer);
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
    let document = Bytes::from(serde_json::to_vec(&graph).map_err(|error| {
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
