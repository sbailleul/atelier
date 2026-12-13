//! Implémentation HTTP de [`Repository`]
//! ([ADR 0004](../../../../docs/adr/0004-recuperation-github.md),
//! [ADR 0005](../../../../docs/adr/0005-bornes-et-debit.md)).
//!
//! - hôte constant `api.github.com`, HTTPS seulement, aucune URL de réponse suivie ;
//! - redirections automatiques désactivées, suivies à la main pour `GET /repos` seulement ;
//! - corps lus en flux avec une taille maximale, délai `min(10 s, temps restant)` ;
//! - quota : plus aucun appel jusqu'à l'échéance ;
//! - `401` : plus aucun appel pendant 60 s, retenu à part du quota ;
//! - jeton lu dans l'environnement, marqué sensible, jamais journalisé ni mis dans une erreur.

mod cache;
#[cfg(test)]
mod tests;

use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use reqwest::header::{ACCEPT, AUTHORIZATION, HeaderMap, HeaderValue, LOCATION};
use reqwest::{StatusCode, Url, redirect};
use serde::Deserialize;
use time::OffsetDateTime;

use self::cache::{Caches, MUTABLE_TTL};
use super::name::RepoName;
use super::source::{ApiError, RepoInfo, Repository, RepositoryReply};
use super::url::encode_path;

const API_BASE: &str = "https://api.github.com";
const API_VERSION: &str = "2026-03-10";
/// Générique, sans donnée personnelle (ADR 0004).
const USER_AGENT: &str = "atelier";
const ACCEPT_JSON: &str = "application/vnd.github+json";
const ACCEPT_SHA: &str = "application/vnd.github.sha";
const ACCEPT_RAW: &str = "application/vnd.github.raw+json";

const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_REDIRECTS: u8 = 3;
const MAX_REPOSITORY_BYTES: usize = 256 * 1024;
/// 1 000 entrées au plus par dossier côté GitHub.
const MAX_LISTING_BYTES: usize = 4 * 1024 * 1024;
const MAX_SHA_BYTES: usize = 64;
const MAX_ERROR_BYTES: usize = 64 * 1024;
const MAX_BRANCH_BYTES: usize = 255;

/// Attente quand GitHub ne donne pas d'échéance (ADR 0004).
const DEFAULT_BACKOFF: time::Duration = time::Duration::seconds(60);
/// Journalisé sur un `401` : sans lui, un jeton expiré ne se voit que par des `502`.
/// Texte constant : le jeton ne peut pas y entrer.
const UNAUTHORIZED_LOG: &str =
    "github: 401 Unauthorized, check that GITHUB_TOKEN is valid and not expired";

/// Pause après un `401` : après plusieurs identifiants invalides, GitHub répond `403` à toute
/// authentification, ce qui passerait pour un refus sur le dépôt (ADR 0004).
const UNAUTHORIZED_PAUSE: Duration = Duration::from_secs(60);
/// Une échéance aberrante ne doit pas bloquer le service indéfiniment.
const MAX_BACKOFF: time::Duration = time::Duration::hours(1);

/// Construction impossible. Ne contient jamais le jeton.
#[derive(Debug)]
pub enum ClientError {
    /// Le jeton ne peut pas être mis dans un en-tête HTTP.
    InvalidToken,
    /// Adresse constante de l'API illisible (défaut de programmation).
    BaseUrl,
    /// Client TLS non initialisable (magasin de certificats, par exemple).
    Http(reqwest::Error),
}

impl std::fmt::Display for ClientError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidToken => f.write_str("invalid GITHUB_TOKEN value"),
            Self::BaseUrl => f.write_str("invalid API base url"),
            Self::Http(_) => f.write_str("cannot build the HTTP client"),
        }
    }
}

impl std::error::Error for ClientError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::InvalidToken | Self::BaseUrl => None,
            Self::Http(error) => Some(error),
        }
    }
}

struct Inner {
    http: reqwest::Client,
    base: Url,
    authorization: Option<HeaderValue>,
    caches: Caches,
    /// Quota épuisé : aucun appel avant cette date, toutes analyses confondues.
    blocked_until: Mutex<Option<OffsetDateTime>>,
    /// Jeton refusé : aucun appel avant cette date. À part du quota, car l'erreur rendue
    /// pendant la pause n'est pas un quota.
    unauthorized_until: Mutex<Option<Instant>>,
    /// [`UNAUTHORIZED_PAUSE`] hors tests.
    unauthorized_pause: Duration,
}

/// Client partagé par toutes les analyses (cache et état du quota).
#[derive(Clone)]
pub struct GithubClient {
    inner: Arc<Inner>,
}

impl GithubClient {
    /// `token` : jeton à grain fin limité aux dépôts publics, ou rien (60 requêtes/h).
    ///
    /// # Errors
    /// Voir [`ClientError`].
    pub fn new(token: Option<&str>) -> Result<Self, ClientError> {
        let base = Url::parse(API_BASE).map_err(|_| ClientError::BaseUrl)?;
        Self::build(Self::builder().https_only(true), base, token)
    }

    /// Lit `GITHUB_TOKEN` ; absent ou vide : appels anonymes.
    ///
    /// # Errors
    /// Voir [`ClientError`].
    pub fn from_env() -> Result<Self, ClientError> {
        match std::env::var("GITHUB_TOKEN") {
            Ok(token) => Self::new(Some(token.trim()).filter(|t| !t.is_empty())),
            Err(std::env::VarError::NotPresent) => Self::new(None),
            Err(std::env::VarError::NotUnicode(_)) => Err(ClientError::InvalidToken),
        }
    }

    /// Faux : à signaler au démarrage (quota de 60 requêtes/h).
    #[must_use]
    pub fn is_authenticated(&self) -> bool {
        self.inner.authorization.is_some()
    }

    /// Accès d'une analyse : mêmes cache et quota, échéance propre.
    #[must_use]
    pub fn for_analysis(&self, deadline: Option<Instant>) -> GithubApi {
        GithubApi {
            inner: Arc::clone(&self.inner),
            deadline,
            fresh: false,
        }
    }

    /// Accès de la vérification de visibilité d'un instantané
    /// ([ADR 0009](../../../../docs/adr/0009-instantanes-partageables.md)) : même quota et mêmes
    /// pauses, mais `GET /repos` ne lit ni n'écrit le cache de visibilité des analyses (5
    /// minutes). Sans cela, un constat de 15 minutes pourrait en cacher 5 de plus et le délai
    /// annoncé ne serait pas tenu.
    #[must_use]
    pub fn for_verification(&self, deadline: Option<Instant>) -> GithubApi {
        GithubApi {
            fresh: true,
            ..self.for_analysis(deadline)
        }
    }

    fn builder() -> reqwest::ClientBuilder {
        reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .redirect(redirect::Policy::none())
            .referer(false)
    }

    fn build(
        builder: reqwest::ClientBuilder,
        base: Url,
        token: Option<&str>,
    ) -> Result<Self, ClientError> {
        let authorization = token
            .map(|token| {
                let mut value = HeaderValue::from_str(&format!("Bearer {token}"))
                    .map_err(|_| ClientError::InvalidToken)?;
                value.set_sensitive(true);
                Ok(value)
            })
            .transpose()?;
        Ok(Self {
            inner: Arc::new(Inner {
                http: builder.build().map_err(ClientError::Http)?,
                base,
                authorization,
                caches: Caches::new(MUTABLE_TTL),
                blocked_until: Mutex::new(None),
                unauthorized_until: Mutex::new(None),
                unauthorized_pause: UNAUTHORIZED_PAUSE,
            }),
        })
    }

    /// Réservé aux tests : cache à durée courte, pour observer l'expiration.
    #[cfg(test)]
    fn for_tests_with_ttl(base: &str, ttl: Duration) -> Self {
        let mut client = Self::for_tests(base, None);
        if let Some(inner) = Arc::get_mut(&mut client.inner) {
            inner.caches = Caches::new(ttl);
        }
        client
    }

    /// Réservé aux tests : pause courte après un `401`, pour observer sa fin.
    #[cfg(test)]
    fn for_tests_with_pause(base: &str, pause: Duration) -> Self {
        let mut client = Self::for_tests(base, None);
        if let Some(inner) = Arc::get_mut(&mut client.inner) {
            inner.unauthorized_pause = pause;
        }
        client
    }

    /// Réservé aux tests : un faux serveur local en HTTP. La production n'a aucun moyen de
    /// changer d'hôte.
    #[cfg(test)]
    fn for_tests(base: &str, token: Option<&str>) -> Self {
        let base = Url::parse(base).unwrap();
        Self::build(Self::builder().no_proxy(), base, token).unwrap()
    }
}

/// Réponse exploitable ; les échecs sont des [`ApiError`].
enum Reply {
    Body(Vec<u8>),
    Redirect(Url),
    NotFound,
    /// `409` ou `422`.
    Unprocessable,
}

/// Délai de la prochaine requête, et s'il est dicté par l'échéance de l'analyse.
/// `None` : l'échéance est passée.
fn request_timeout(deadline: Option<Instant>, now: Instant) -> Option<(Duration, bool)> {
    let Some(deadline) = deadline else {
        return Some((REQUEST_TIMEOUT, false));
    };
    let remaining = deadline.saturating_duration_since(now);
    if remaining.is_zero() {
        None
    } else if remaining < REQUEST_TIMEOUT {
        Some((remaining, true))
    } else {
        Some((REQUEST_TIMEOUT, false))
    }
}

fn header_number(headers: &HeaderMap, name: &str) -> Option<i64> {
    headers.get(name)?.to_str().ok()?.trim().parse().ok()
}

/// Échéance du quota si la réponse `403`/`429` en est une (ADR 0004).
fn quota_reset(
    status: StatusCode,
    headers: &HeaderMap,
    body: &[u8],
    now: OffsetDateTime,
) -> Option<OffsetDateTime> {
    let retry_after = header_number(headers, "retry-after");
    let exhausted = header_number(headers, "x-ratelimit-remaining") == Some(0);
    let limited = status == StatusCode::TOO_MANY_REQUESTS
        || exhausted
        || headers.contains_key("retry-after")
        || String::from_utf8_lossy(body)
            .to_ascii_lowercase()
            .contains("rate limit");
    if !limited {
        return None;
    }
    let announced = match retry_after {
        Some(seconds) => now.checked_add(time::Duration::seconds(seconds)),
        None if exhausted => header_number(headers, "x-ratelimit-reset")
            .and_then(|at| OffsetDateTime::from_unix_timestamp(at).ok()),
        None => None,
    };
    let reset = announced
        .filter(|at| *at > now)
        .unwrap_or(now + DEFAULT_BACKOFF);
    Some(reset.min(now + MAX_BACKOFF))
}

async fn read_bounded(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>, BodyError> {
    if response.content_length().is_some_and(|n| n > max as u64) {
        return Err(BodyError::TooLarge);
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(BodyError::Transport)? {
        if chunk.len() > max - body.len() {
            return Err(BodyError::TooLarge);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

enum BodyError {
    TooLarge,
    Transport(reqwest::Error),
}

fn is_sha(text: &str) -> bool {
    text.len() == 40 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Accès à GitHub pour une analyse.
pub struct GithubApi {
    inner: Arc<Inner>,
    deadline: Option<Instant>,
    /// Vérification de visibilité : ne s'appuie pas sur le cache de visibilité des analyses.
    fresh: bool,
}

impl GithubApi {
    /// URL sous l'hôte constant. `path` est déjà encodé.
    fn url(&self, path: &str) -> Result<Url, ApiError> {
        self.inner.base.join(path).map_err(|_| ApiError::Unreadable)
    }

    fn repo_path(repo: &RepoName) -> Result<String, ApiError> {
        let path = encode_path(&repo.full()).ok_or(ApiError::NotFound)?;
        Ok(format!("/repos/{path}"))
    }

    fn blocked_until(&self, now: OffsetDateTime) -> Option<OffsetDateTime> {
        let blocked = self
            .inner
            .blocked_until
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        blocked.filter(|until| *until > now)
    }

    fn block_until(&self, reset_at: OffsetDateTime) {
        let mut blocked = self
            .inner
            .blocked_until
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        *blocked = Some(blocked.map_or(reset_at, |current| current.max(reset_at)));
    }

    fn is_paused_after_unauthorized(&self, now: Instant) -> bool {
        let paused = self
            .inner
            .unauthorized_until
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        paused.is_some_and(|until| until > now)
    }

    fn pause_after_unauthorized(&self, now: Instant) {
        let mut paused = self
            .inner
            .unauthorized_until
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        *paused = now.checked_add(self.inner.unauthorized_pause);
    }

    async fn get(&self, url: Url, accept: &'static str, max: usize) -> Result<Reply, ApiError> {
        // Examinée avant le quota : un jeton refusé ne doit pas passer pour un quota.
        if self.is_paused_after_unauthorized(Instant::now()) {
            return Err(ApiError::Unauthorized);
        }
        if let Some(reset_at) = self.blocked_until(OffsetDateTime::now_utc()) {
            return Err(ApiError::QuotaExhausted { reset_at });
        }
        let (timeout, by_deadline) =
            request_timeout(self.deadline, Instant::now()).ok_or(ApiError::DeadlineExceeded)?;
        let transport = |error: reqwest::Error| {
            if by_deadline && error.is_timeout() {
                ApiError::DeadlineExceeded
            } else {
                ApiError::Unreadable
            }
        };

        let mut request = self
            .inner
            .http
            .get(url.clone())
            .timeout(timeout)
            .header(ACCEPT, accept)
            .header("x-github-api-version", API_VERSION);
        if let Some(authorization) = &self.inner.authorization {
            request = request.header(AUTHORIZATION, authorization.clone());
        }
        let response = request.send().await.map_err(transport)?;

        let status = response.status();
        match status {
            StatusCode::OK => match read_bounded(response, max).await {
                Ok(body) => Ok(Reply::Body(body)),
                Err(BodyError::TooLarge) => Err(ApiError::TooLarge),
                Err(BodyError::Transport(error)) => Err(transport(error)),
            },
            StatusCode::MOVED_PERMANENTLY
            | StatusCode::FOUND
            | StatusCode::TEMPORARY_REDIRECT
            | StatusCode::PERMANENT_REDIRECT => response
                .headers()
                .get(LOCATION)
                .and_then(|value| value.to_str().ok())
                .and_then(|location| url.join(location).ok())
                .map(Reply::Redirect)
                .ok_or(ApiError::Unreadable),
            StatusCode::NOT_FOUND => Ok(Reply::NotFound),
            StatusCode::UNAUTHORIZED => {
                eprintln!("{UNAUTHORIZED_LOG}");
                self.pause_after_unauthorized(Instant::now());
                Err(ApiError::Unauthorized)
            }
            StatusCode::CONFLICT | StatusCode::UNPROCESSABLE_ENTITY => Ok(Reply::Unprocessable),
            StatusCode::FORBIDDEN | StatusCode::TOO_MANY_REQUESTS => {
                let headers = response.headers().clone();
                let body = read_bounded(response, MAX_ERROR_BYTES).await;
                let text = body.as_deref().unwrap_or_default();
                // Le quota est examiné en premier : il l'emporte sur le refus.
                if let Some(reset_at) =
                    quota_reset(status, &headers, text, OffsetDateTime::now_utc())
                {
                    self.block_until(reset_at);
                    return Err(ApiError::QuotaExhausted { reset_at });
                }
                match body {
                    // Corps coupé : une limite secondaire ne peut pas être écartée.
                    Err(BodyError::Transport(error)) => Err(transport(error)),
                    Ok(_) | Err(BodyError::TooLarge) => Err(ApiError::AccessDenied),
                }
            }
            _ => Err(ApiError::Unreadable),
        }
    }

    /// Une redirection n'est suivie que vers la même origine, sans identifiants.
    fn same_origin(&self, url: &Url) -> bool {
        url.origin() == self.inner.base.origin()
            && url.username().is_empty()
            && url.password().is_none()
    }
}

#[derive(Deserialize)]
struct RepositoryBody {
    id: u64,
    full_name: String,
    private: bool,
    visibility: Option<String>,
    default_branch: String,
}

#[derive(Deserialize)]
struct Entry {
    name: String,
    #[serde(rename = "type")]
    kind: String,
}

fn parse_repository(body: &[u8]) -> Result<RepoInfo, ApiError> {
    let body: RepositoryBody = serde_json::from_slice(body).map_err(|_| ApiError::Unreadable)?;
    // Les deux champs sont exigés : un dépôt `internal` a `private` à vrai ou une autre
    // visibilité, et un champ absent ne prouve rien. Même réponse qu'un dépôt inexistant.
    if body.private || body.visibility.as_deref() != Some("public") {
        return Err(ApiError::NotFound);
    }
    let name = RepoName::parse(&body.full_name).ok_or(ApiError::Unreadable)?;
    let branch = body.default_branch;
    if branch.len() > MAX_BRANCH_BYTES
        || branch.chars().any(char::is_control)
        || encode_path(&branch).is_none()
    {
        return Err(ApiError::Unreadable);
    }
    Ok(RepoInfo {
        id: body.id,
        name,
        default_branch: branch,
    })
}

impl GithubApi {
    /// `GET /repos`, en suivant à la main les redirections d'un dépôt renommé.
    async fn fetch_repository(
        &self,
        repo: &RepoName,
        redirects: &mut u8,
    ) -> Result<RepoInfo, ApiError> {
        if !self.fresh
            && let Some(info) = self.inner.caches.repository(repo)
        {
            return Ok(info);
        }
        let mut url = self.url(&Self::repo_path(repo)?)?;
        loop {
            match self.get(url, ACCEPT_JSON, MAX_REPOSITORY_BYTES).await? {
                Reply::Body(body) => {
                    // La visibilité est lue sur la réponse d'arrivée.
                    let info = parse_repository(&body)?;
                    if !self.fresh {
                        self.inner.caches.insert_repository(repo, &info);
                    }
                    return Ok(info);
                }
                Reply::Redirect(next) if *redirects < MAX_REDIRECTS && self.same_origin(&next) => {
                    *redirects += 1;
                    url = next;
                }
                Reply::NotFound => return Err(ApiError::NotFound),
                Reply::Redirect(_) | Reply::Unprocessable => return Err(ApiError::Unreadable),
            }
        }
    }
}

impl Repository for GithubApi {
    async fn repository(&self, repo: &RepoName) -> RepositoryReply {
        let mut redirects = 0;
        let result = self.fetch_repository(repo, &mut redirects).await;
        RepositoryReply { redirects, result }
    }

    async fn resolve_ref(&self, repo: &RepoName, git_ref: &str) -> Result<String, ApiError> {
        if let Some(known) = self.inner.caches.commit(repo, git_ref) {
            return known.ok_or(ApiError::NotFound);
        }
        let encoded = encode_path(git_ref).ok_or(ApiError::NotFound)?;
        let url = self.url(&format!("{}/commits/{encoded}", Self::repo_path(repo)?))?;
        match self.get(url, ACCEPT_SHA, MAX_SHA_BYTES).await {
            Ok(Reply::Body(body)) => {
                let sha = std::str::from_utf8(&body)
                    .ok()
                    .map(str::trim)
                    .filter(|sha| is_sha(sha))
                    .ok_or(ApiError::Unreadable)?;
                self.inner.caches.insert_commit(repo, git_ref, Some(sha));
                Ok(sha.to_owned())
            }
            // GitHub répond `422` à une ref inconnue, `409` à un dépôt vide.
            // Gardé 5 minutes aussi : une branche est d'abord cherchée comme tag.
            Ok(Reply::NotFound | Reply::Unprocessable) => {
                self.inner.caches.insert_commit(repo, git_ref, None);
                Err(ApiError::NotFound)
            }
            Ok(Reply::Redirect(_)) | Err(ApiError::TooLarge) => Err(ApiError::Unreadable),
            Err(error) => Err(error),
        }
    }

    async fn list_workflows(&self, repo: &RepoName, commit: &str) -> Result<Vec<String>, ApiError> {
        if !is_sha(commit) {
            return Err(ApiError::Unreadable);
        }
        let url = self.url(&format!(
            "{}/contents/.github/workflows?ref={commit}",
            Self::repo_path(repo)?
        ))?;
        match self.get(url, ACCEPT_JSON, MAX_LISTING_BYTES).await? {
            Reply::Body(body) => {
                let value: serde_json::Value =
                    serde_json::from_slice(&body).map_err(|_| ApiError::Unreadable)?;
                // Un objet : `.github/workflows` est un fichier, pas un dossier.
                if !value.is_array() {
                    return Err(ApiError::NotFound);
                }
                let entries: Vec<Entry> =
                    serde_json::from_value(value).map_err(|_| ApiError::Unreadable)?;
                Ok(entries
                    .into_iter()
                    .filter(|e| e.kind == "file" || e.kind == "symlink")
                    .map(|e| e.name)
                    .collect())
            }
            Reply::NotFound => Err(ApiError::NotFound),
            Reply::Redirect(_) | Reply::Unprocessable => Err(ApiError::Unreadable),
        }
    }

    async fn read_file(
        &self,
        repo: &RepoName,
        commit: &str,
        path: &str,
        max_bytes: usize,
    ) -> Result<Vec<u8>, ApiError> {
        if !is_sha(commit) {
            return Err(ApiError::Unreadable);
        }
        if let Some(cached) = self.inner.caches.file(repo, commit, path) {
            return match cached {
                Some(content) if content.len() > max_bytes => Err(ApiError::TooLarge),
                Some(content) => Ok(content.to_vec()),
                None => Err(ApiError::NotFound),
            };
        }
        let encoded = encode_path(path).ok_or(ApiError::NotFound)?;
        let url = self.url(&format!(
            "{}/contents/{encoded}?ref={commit}",
            Self::repo_path(repo)?
        ))?;
        match self.get(url, ACCEPT_RAW, max_bytes).await? {
            Reply::Body(body) => {
                self.inner.caches.insert_file(repo, commit, path, &body);
                Ok(body)
            }
            Reply::NotFound => {
                self.inner.caches.insert_absent_file(repo, commit, path);
                Err(ApiError::NotFound)
            }
            Reply::Redirect(_) | Reply::Unprocessable => Err(ApiError::Unreadable),
        }
    }
}
