//! Vérification de visibilité à la lecture de `GET /api/snapshots/{snapshotId}` de bout en bout
//! ([ADR 0009](../../docs/adr/0009-instantanes-partageables.md)) : constats gardés, dépôt devenu
//! privé, supprimé ou recréé, pannes de GitHub, budgets et débit. GitHub est simulé, aucun accès
//! réseau extérieur.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::{HeaderMap, Method, Request, StatusCode, header};
use backend::github::{ApiError, RepoInfo, RepoName, Repository, RepositoryReply};
use backend::{Config, Provider, SnapshotConfig, app};
use serde_json::{Value, json};
use tempfile::TempDir;
use time::OffsetDateTime;
use tokio::sync::{Notify, Semaphore};
use tower::ServiceExt;

const SHA: &str = "0123456789abcdef0123456789abcdef01234567";

/// Ce que GitHub répond pour un dépôt.
#[derive(Clone, Copy, Debug)]
enum Remote {
    /// Public, avec cet identifiant numérique.
    Public(u64),
    /// Public, mais renommé : GitHub redirige vers un autre nom et garde l'identifiant.
    Renamed(u64),
    /// `404`, ou privé : même réponse (ADR 0004).
    Hidden,
    Fails(ApiError),
}

/// Le faux GitHub, partagé entre le test et le service.
struct Remotes {
    repositories: Mutex<HashMap<String, Remote>>,
    /// Appels faits pour des analyses, et pour des vérifications.
    analysis_calls: AtomicUsize,
    verification_calls: AtomicUsize,
    /// Dépôts demandés par les vérifications, dans l'ordre.
    asked: Mutex<Vec<String>>,
    /// Redirections que chaque réponse de vérification dit avoir suivies.
    redirects: AtomicUsize,
    /// Attente avant chaque réponse de vérification, en millisecondes.
    delay_ms: AtomicUsize,
    /// Les vérifications attendent un permis de `gate` après avoir prévenu `entered`.
    gated: AtomicBool,
    gate: Semaphore,
    entered: Notify,
}

impl Default for Remotes {
    fn default() -> Self {
        Self {
            repositories: Mutex::default(),
            analysis_calls: AtomicUsize::new(0),
            verification_calls: AtomicUsize::new(0),
            asked: Mutex::default(),
            redirects: AtomicUsize::new(0),
            delay_ms: AtomicUsize::new(0),
            gated: AtomicBool::new(false),
            gate: Semaphore::new(0),
            entered: Notify::new(),
        }
    }
}

impl Remotes {
    fn set(&self, name: &str, remote: Remote) {
        self.repositories
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(name.to_owned(), remote);
    }

    fn set_all(&self, remote: Remote) {
        for name in ["o/repo", "o/dep", "o/a", "o/b", "o/c", "o/d"] {
            self.set(name, remote);
        }
    }

    /// Tout redevient public, avec l'identifiant de l'analyse.
    fn reset(&self) {
        self.repositories
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clear();
    }

    fn verifications(&self) -> usize {
        self.verification_calls.load(Ordering::SeqCst)
    }

    fn asked(&self) -> Vec<String> {
        self.asked
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    fn lookup(&self, repo: &RepoName) -> Remote {
        let known = self
            .repositories
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&repo.full())
            .copied();
        known.unwrap_or_else(|| Remote::Public(identifier(repo)))
    }
}

fn identifier(repo: &RepoName) -> u64 {
    u64::try_from(repo.repo().len()).unwrap_or(0)
}

#[derive(Clone)]
struct Fake(Arc<Remotes>);

struct Api {
    remotes: Arc<Remotes>,
    verification: bool,
}

impl Provider for Fake {
    type Api = Api;

    fn for_analysis(&self, _: Instant) -> Api {
        Api {
            remotes: Arc::clone(&self.0),
            verification: false,
        }
    }

    fn for_verification(&self, _: Instant) -> Api {
        Api {
            remotes: Arc::clone(&self.0),
            verification: true,
        }
    }
}

impl Repository for Api {
    async fn repository(&self, repo: &RepoName) -> RepositoryReply {
        let remotes = &self.remotes;
        if !self.verification {
            remotes.analysis_calls.fetch_add(1, Ordering::SeqCst);
            return RepositoryReply {
                redirects: 0,
                result: Ok(RepoInfo {
                    id: identifier(repo),
                    name: repo.clone(),
                    default_branch: "main".to_owned(),
                }),
            };
        }
        remotes.verification_calls.fetch_add(1, Ordering::SeqCst);
        remotes
            .asked
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(repo.full());
        if remotes.gated.load(Ordering::SeqCst) {
            remotes.entered.notify_one();
            if let Ok(permit) = remotes.gate.acquire().await {
                permit.forget();
            }
        }
        let delay = remotes.delay_ms.load(Ordering::SeqCst);
        if delay > 0 {
            tokio::time::sleep(Duration::from_millis(delay as u64)).await;
        }
        let redirects = u8::try_from(remotes.redirects.load(Ordering::SeqCst)).unwrap_or(0);
        let result = match remotes.lookup(repo) {
            Remote::Public(id) => Ok(RepoInfo {
                id,
                name: repo.clone(),
                default_branch: "main".to_owned(),
            }),
            Remote::Renamed(id) => Ok(RepoInfo {
                id,
                name: RepoName::new("o", "renamed").unwrap(),
                default_branch: "main".to_owned(),
            }),
            Remote::Hidden => Err(ApiError::NotFound),
            Remote::Fails(error) => Err(error),
        };
        RepositoryReply { redirects, result }
    }

    async fn resolve_ref(&self, _: &RepoName, _: &str) -> Result<String, ApiError> {
        Ok(SHA.to_owned())
    }

    async fn list_workflows(&self, _: &RepoName, _: &str) -> Result<Vec<String>, ApiError> {
        Ok(vec!["ci.yml".to_owned()])
    }

    async fn read_file(
        &self,
        repo: &RepoName,
        _: &str,
        _: &str,
        _: usize,
    ) -> Result<Vec<u8>, ApiError> {
        Ok(if repo.repo() == "dep" {
            "runs:\n  using: node24\n".into()
        } else {
            "jobs:\n  a:\n    steps:\n      - uses: o/dep@v1\n".into()
        })
    }
}

// --- Service ---

struct Shared {
    app: Router,
    dir: TempDir,
    remotes: Arc<Remotes>,
}

fn shared() -> Shared {
    shared_with(|_| {})
}

fn shared_with(tune: impl FnOnce(&mut Config)) -> Shared {
    let dir = tempfile::tempdir().unwrap();
    let mut config = Config {
        trust_client_ip: true,
        snapshots: Some(SnapshotConfig::new(dir.path())),
        ..Config::default()
    };
    tune(&mut config);
    let remotes = Arc::new(Remotes::default());
    Shared {
        app: app(Fake(Arc::clone(&remotes)), config).unwrap(),
        dir,
        remotes,
    }
}

// --- Contrat et requêtes ---

fn contract() -> &'static Value {
    static CONTRACT: OnceLock<Value> = OnceLock::new();
    CONTRACT.get_or_init(|| {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../docs/api/openapi.yaml");
        serde_saphyr::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    })
}

struct Reply {
    status: StatusCode,
    headers: HeaderMap,
    body: Vec<u8>,
}

impl Reply {
    fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap()
    }

    fn code(&self) -> String {
        self.json()["code"].as_str().unwrap_or_default().to_owned()
    }

    fn retry_after(&self) -> Option<u64> {
        self.headers
            .get(header::RETRY_AFTER)
            .map(|v| v.to_str().unwrap().parse().unwrap())
    }
}

/// Statut déclaré, type de contenu, `Retry-After` et `Cache-Control` conformes au contrat.
fn assert_contract(method: &Method, path: &str, reply: &Reply) {
    let operation = &contract()["paths"][path][method.as_str().to_ascii_lowercase()];
    let declared = &operation["responses"][reply.status.as_str()];
    assert!(
        declared.is_object(),
        "statut non déclaré : {}",
        reply.status
    );
    let content_type = reply.headers[header::CONTENT_TYPE].to_str().unwrap();
    assert!(declared["content"][content_type]["schema"].is_object());
    assert_eq!(
        reply.headers.contains_key(header::RETRY_AFTER),
        declared["headers"]["Retry-After"].is_object(),
        "Retry-After pour {}",
        reply.status
    );
    assert_eq!(
        reply.headers.contains_key(header::CACHE_CONTROL),
        declared["headers"]["Cache-Control"].is_object(),
        "Cache-Control pour {}",
        reply.status
    );
}

async fn send(app: &Router, request: Request<Body>) -> Reply {
    let response = app.clone().oneshot(request).await.unwrap();
    let (parts, body) = response.into_parts();
    Reply {
        status: parts.status,
        headers: parts.headers,
        body: to_bytes(body, usize::MAX).await.unwrap().to_vec(),
    }
}

/// Analyse `o/<name>` : les dépôts vérifiés seront `o/<name>` et `o/dep`.
async fn analyze(app: &Router, name: &str, client: &str) -> String {
    let body = json!({ "repositoryUrl": format!("https://github.com/o/{name}") });
    let request = Request::post("/api/analyses")
        .header(header::CONTENT_TYPE, "application/json")
        .header("x-client-ip", client)
        .body(Body::from(body.to_string()))
        .unwrap();
    let reply = send(app, request).await;
    assert_eq!(reply.status, StatusCode::OK);
    reply.json()["analysisId"].as_str().unwrap().to_owned()
}

fn post(client: &str, analysis_id: &str) -> Request<Body> {
    Request::post("/api/snapshots")
        .header(header::CONTENT_TYPE, "application/json")
        .header("x-client-ip", client)
        .body(Body::from(json!({ "analysisId": analysis_id }).to_string()))
        .unwrap()
}

async fn create(app: &Router, analysis_id: &str, client: &str) -> Reply {
    let reply = send(app, post(client, analysis_id)).await;
    assert_contract(&Method::POST, "/api/snapshots", &reply);
    reply
}

/// Un lien de `o/<name>` : analyse puis création, chacune par un client qui lui est propre.
async fn link(app: &Router, name: &str) -> String {
    static NEXT: AtomicUsize = AtomicUsize::new(1);
    let client = format!("198.51.100.{}", NEXT.fetch_add(1, Ordering::SeqCst));
    let analysis = analyze(app, name, &client).await;
    let created = create(app, &analysis, &client).await;
    assert_eq!(created.status, StatusCode::CREATED);
    created.json()["id"].as_str().unwrap().to_owned()
}

async fn read_as(app: &Router, id: &str, client: &str) -> Reply {
    let request = Request::get(format!("/api/snapshots/{id}"))
        .header("x-client-ip", client)
        .body(Body::empty())
        .unwrap();
    let reply = send(app, request).await;
    assert_contract(&Method::GET, "/api/snapshots/{snapshotId}", &reply);
    reply
}

async fn read(app: &Router, id: &str) -> Reply {
    read_as(app, id, "192.0.2.1").await
}

fn files(dir: &std::path::Path) -> usize {
    std::fs::read_dir(dir).unwrap().count()
}

/// Un lien que rien n'a jamais créé : la réponse de référence d'un `404`.
async fn unknown(app: &Router) -> Reply {
    read(app, "0f3a9c1e5b7d42688a0c4e2f9b1d6a37").await
}

fn assert_same_as_unknown(reply: &Reply, reference: &Reply) {
    assert_eq!(reply.status, StatusCode::NOT_FOUND);
    assert_eq!(reply.status, reference.status);
    assert_eq!(reply.body, reference.body);
    assert_eq!(reply.headers, reference.headers);
}

// --- Dépôts publics ---

#[tokio::test]
async fn a_snapshot_whose_repositories_are_all_public_is_shown() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared();
    let id = link(&app, "repo").await;
    let reply = read(&app, &id).await;
    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.headers[header::CACHE_CONTROL], "no-store");
    assert_eq!(reply.json()["graph"]["source"]["name"], "o/repo");
    // Le dépôt analysé et la dépendance, une seule fois chacun, en série.
    assert_eq!(remotes.asked(), ["o/repo", "o/dep"]);
}

#[tokio::test]
async fn a_verdict_is_kept_for_every_snapshot_and_a_cached_read_costs_no_token() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared_with(|config| {
        config.verification.reads_burst = 1;
    });
    let id = link(&app, "repo").await;
    assert_eq!(read(&app, &id).await.status, StatusCode::OK);
    let calls = remotes.verifications();
    // Le jeton de ce client est dépensé ; le constat tient lieu de vérification.
    for _ in 0..12 {
        assert_eq!(read(&app, &id).await.status, StatusCode::OK);
    }
    assert_eq!(remotes.verifications(), calls);
    // Un autre lien qui cite `o/dep` ne redemande que son propre dépôt.
    let other = link(&app, "a").await;
    assert_eq!(
        read_as(&app, &other, "192.0.2.9").await.status,
        StatusCode::OK
    );
    assert_eq!(remotes.verifications(), calls + 1);
    assert_eq!(remotes.asked().last().map(String::as_str), Some("o/a"));
}

#[tokio::test]
async fn the_verification_does_not_reuse_the_analysis_calls() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared();
    let id = link(&app, "repo").await;
    let analysis_calls = remotes.analysis_calls.load(Ordering::SeqCst);
    assert!(analysis_calls > 0);
    read(&app, &id).await;
    assert_eq!(
        remotes.analysis_calls.load(Ordering::SeqCst),
        analysis_calls
    );
}

#[tokio::test]
async fn a_renamed_repository_that_stays_public_is_followed() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared();
    let id = link(&app, "repo").await;
    // Même identifiant sous un autre nom : la redirection est suivie.
    remotes.set(
        "o/dep",
        Remote::Renamed(identifier(&RepoName::new("o", "dep").unwrap())),
    );
    assert_eq!(read(&app, &id).await.status, StatusCode::OK);
}

// --- Dépôt qui n'est plus public ---

#[tokio::test]
async fn a_repository_that_is_no_longer_public_hides_the_whole_snapshot_like_an_unknown_link() {
    for (hidden, remote) in [
        ("o/repo", Remote::Hidden),
        // Une dépendance suffit, même quand le dépôt analysé est public.
        ("o/dep", Remote::Hidden),
        // Supprimé puis recréé, ou nom repris : autre identifiant.
        ("o/repo", Remote::Public(99)),
        ("o/dep", Remote::Public(99)),
    ] {
        let Shared { app, dir, remotes } = shared();
        let reference = unknown(&app).await;
        let id = link(&app, "repo").await;
        remotes.set(hidden, remote);
        let reply = read(&app, &id).await;
        assert_same_as_unknown(&reply, &reference);
        assert_eq!(reply.code(), "snapshot_not_found");
        assert_eq!(
            files(dir.path()),
            1,
            "le fichier reste : {hidden} {remote:?}"
        );
    }
}

#[tokio::test]
async fn the_check_stops_at_the_first_repository_that_is_no_longer_public() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared();
    let id = link(&app, "repo").await;
    remotes.set("o/repo", Remote::Hidden);
    assert_eq!(read(&app, &id).await.status, StatusCode::NOT_FOUND);
    assert_eq!(remotes.asked(), ["o/repo"]);
}

#[tokio::test]
async fn an_unknown_link_costs_no_call_and_no_token() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared_with(|config| config.verification.reads_burst = 1);
    for _ in 0..5 {
        assert_eq!(unknown(&app).await.status, StatusCode::NOT_FOUND);
    }
    assert_eq!(remotes.verifications(), 0);
    let id = link(&app, "repo").await;
    // Le jeton du client est encore là.
    assert_eq!(read(&app, &id).await.status, StatusCode::OK);
}

#[tokio::test]
async fn a_hidden_link_comes_back_with_its_repository_and_never_sooner_than_the_verdict_lifetime() {
    let ttl = Duration::from_millis(600);
    let Shared { app, dir, remotes } = shared_with(|config| config.verification.ttl = ttl);
    let reference = unknown(&app).await;
    let id = link(&app, "repo").await;
    assert_eq!(read(&app, &id).await.status, StatusCode::OK);
    let calls = remotes.verifications();

    // Devenu privé : le constat en cache vaut encore, aucun appel.
    remotes.set("o/dep", Remote::Hidden);
    assert_eq!(read(&app, &id).await.status, StatusCode::OK);
    assert_eq!(remotes.verifications(), calls);

    // Le constat échu n'est pas réutilisé, même périmé de peu.
    tokio::time::sleep(ttl + Duration::from_millis(300)).await;
    assert_same_as_unknown(&read(&app, &id).await, &reference);
    let calls = remotes.verifications();
    assert!(calls > 2);
    // Le « non public » est gardé lui aussi.
    remotes.set("o/dep", Remote::Public(3));
    assert_eq!(read(&app, &id).await.status, StatusCode::NOT_FOUND);
    assert_eq!(remotes.verifications(), calls);

    // Redevenu public : le lien réapparaît, son fichier n'a jamais été touché.
    tokio::time::sleep(ttl + Duration::from_millis(300)).await;
    assert_eq!(files(dir.path()), 1);
    assert_eq!(read(&app, &id).await.status, StatusCode::OK);
}

#[tokio::test]
async fn a_known_non_public_verdict_wins_over_the_client_limit_and_over_github_failures() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared_with(|config| config.verification.reads_burst = 1);
    let first = link(&app, "a").await;
    let second = link(&app, "b").await;
    remotes.set("o/dep", Remote::Hidden);
    // Dépense le seul jeton du client, et garde `o/dep` comme non public.
    assert_eq!(
        read_as(&app, &first, "192.0.2.7").await.status,
        StatusCode::NOT_FOUND
    );
    let calls = remotes.verifications();

    remotes.set_all(Remote::Fails(ApiError::Unreadable));
    // `o/b` n'est pas constaté et le client n'a plus de jeton : ni `429` ni `503`.
    for id in [&second, &first] {
        assert_eq!(
            read_as(&app, id, "192.0.2.7").await.status,
            StatusCode::NOT_FOUND
        );
    }
    assert_eq!(remotes.verifications(), calls);
}

// --- Débit du client ---

#[tokio::test]
async fn reads_that_need_github_are_limited_per_client_and_cached_reads_are_not() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared_with(|config| config.verification.reads_burst = 2);
    let (a, b, c) = (
        link(&app, "a").await,
        link(&app, "b").await,
        link(&app, "c").await,
    );
    assert_eq!(read_as(&app, &a, "192.0.2.7").await.status, StatusCode::OK);
    assert_eq!(read_as(&app, &b, "192.0.2.7").await.status, StatusCode::OK);
    let calls = remotes.verifications();

    let limited = read_as(&app, &c, "192.0.2.7").await;
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(limited.code(), "rate_limited");
    // 30 par heure : un jeton toutes les deux minutes.
    assert!((115..=120).contains(&limited.retry_after().unwrap()));
    assert_eq!(remotes.verifications(), calls, "aucun appel à GitHub");

    // Servi par les constats : sans jeton. Un autre client a les siens.
    assert_eq!(read_as(&app, &a, "192.0.2.7").await.status, StatusCode::OK);
    assert_eq!(read_as(&app, &c, "192.0.2.8").await.status, StatusCode::OK);
}

// --- GitHub ne répond pas ---

#[tokio::test]
async fn when_github_cannot_answer_nothing_is_shown_and_nothing_is_kept() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared();
    let id = link(&app, "repo").await;
    let in_minutes = |m| OffsetDateTime::now_utc() + time::Duration::minutes(m);
    let cases = [
        (
            ApiError::QuotaExhausted {
                reset_at: in_minutes(10),
            },
            598..=601,
        ),
        // GitHub annonce moins que le plancher : 60 au moins.
        (
            ApiError::QuotaExhausted {
                reset_at: OffsetDateTime::now_utc() + time::Duration::seconds(5),
            },
            60..=60,
        ),
        (ApiError::Unauthorized, 60..=60),
        (ApiError::Unreadable, 10..=60),
        (ApiError::AccessDenied, 10..=60),
        (ApiError::TooLarge, 10..=60),
        (ApiError::DeadlineExceeded, 10..=60),
    ];
    for (error, wait) in cases {
        remotes.set_all(Remote::Fails(error));
        let reply = read(&app, &id).await;
        assert_eq!(reply.status, StatusCode::SERVICE_UNAVAILABLE, "{error:?}");
        assert_eq!(reply.code(), "snapshot_unavailable");
        let retry_after = reply.retry_after().unwrap();
        assert!(wait.contains(&retry_after), "{error:?} : {retry_after}");
    }
    // Rien n'a été gardé : dès que GitHub répond, le lien se lit.
    remotes.reset();
    assert_eq!(read(&app, &id).await.status, StatusCode::OK);
}

#[tokio::test]
async fn a_failure_after_some_repositories_keeps_what_was_established() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared();
    let id = link(&app, "repo").await;
    remotes.set("o/dep", Remote::Fails(ApiError::Unreadable));
    assert_eq!(
        read(&app, &id).await.status,
        StatusCode::SERVICE_UNAVAILABLE
    );
    // Réessayer avance : `o/repo` est constaté, seul `o/dep` est redemandé.
    remotes.reset();
    assert_eq!(read(&app, &id).await.status, StatusCode::OK);
    assert_eq!(remotes.asked(), ["o/repo", "o/dep", "o/dep"]);
}

// --- Budget, places et durée ---

#[tokio::test]
async fn the_call_budget_is_shared_by_all_clients() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared_with(|config| {
        config.verification.calls_per_hour = 1;
        config.verification.calls_burst = 1;
    });
    let id = link(&app, "repo").await;
    // `o/repo` prend l'unique jeton ; `o/dep` n'en trouve plus.
    let refused = read(&app, &id).await;
    assert_eq!(refused.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(refused.code(), "snapshot_unavailable");
    // Un jeton par heure : l'attente annoncée est celle du prochain jeton.
    assert!((3_500..=3_600).contains(&refused.retry_after().unwrap()));
    // Un autre client n'y change rien ; `o/repo` est constaté, pas d'appel de plus.
    let again = read_as(&app, &id, "192.0.2.99").await;
    assert_eq!(again.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(remotes.verifications(), 1);
}

#[tokio::test]
async fn the_redirects_followed_count_in_the_call_budget() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared_with(|config| {
        config.verification.calls_per_hour = 1;
        config.verification.calls_burst = 3;
    });
    let id = link(&app, "repo").await;
    // L'appel et ses deux redirections vident le budget : `o/dep` n'est pas demandé.
    remotes.redirects.store(2, Ordering::SeqCst);
    let refused = read(&app, &id).await;
    assert_eq!(refused.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(remotes.verifications(), 1);
}

#[tokio::test]
async fn only_so_many_verifications_run_at_once() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared_with(|config| config.verification.concurrent = 1);
    let (a, b) = (link(&app, "a").await, link(&app, "b").await);
    remotes.gated.store(true, Ordering::SeqCst);
    let slow = tokio::spawn({
        let app = app.clone();
        async move { read_as(&app, &a, "192.0.2.1").await }
    });
    remotes.entered.notified().await;

    let refused = read_as(&app, &b, "192.0.2.2").await;
    assert_eq!(refused.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(refused.code(), "snapshot_unavailable");
    assert_eq!(refused.retry_after(), Some(10));

    remotes.gate.add_permits(10);
    assert_eq!(slow.await.unwrap().status, StatusCode::OK);
    // La place est rendue.
    assert_eq!(read_as(&app, &b, "192.0.2.2").await.status, StatusCode::OK);
}

#[tokio::test]
async fn a_verification_that_takes_too_long_is_unavailable_and_keeps_its_progress() {
    let Shared {
        app,
        dir: _dir,
        remotes,
    } = shared_with(|config| config.verification.timeout = Duration::from_millis(500));
    let id = link(&app, "repo").await;
    remotes.delay_ms.store(5_000, Ordering::SeqCst);
    let started = Instant::now();
    let slow = read(&app, &id).await;
    assert!(started.elapsed() < Duration::from_secs(4));
    assert_eq!(slow.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(slow.code(), "snapshot_unavailable");
    assert_eq!(slow.retry_after(), Some(10));

    remotes.delay_ms.store(0, Ordering::SeqCst);
    assert_eq!(read(&app, &id).await.status, StatusCode::OK);
}

// --- Création : le débit est consommé même si le stockage est plein ---

#[tokio::test]
async fn the_creation_rate_is_spent_even_when_the_storage_is_full() {
    let Shared {
        app,
        dir,
        remotes: _,
    } = shared_with(|config| {
        let snapshots = config.snapshots.as_mut().unwrap();
        snapshots.max_total_mib = 1;
        // Un fichier d'un Mio, qui n'est pas un instantané lisible : il occupe le volume.
        let filler = snapshots.dir.join(format!("{}.json", "ab".repeat(16)));
        std::fs::write(filler, vec![b'x'; 1024 * 1024 - 1]).unwrap();
    });
    let owner = "192.0.2.200";
    let mut analyses = Vec::new();
    for (index, name) in ["a", "b", "c", "d"].into_iter().enumerate() {
        // Les analyses viennent d'autres clients : seules les créations comptent ici.
        analyses.push(analyze(&app, name, &format!("192.0.2.{}", 10 + index)).await);
    }
    // Rafale de trois : chaque refus pour place consomme un jeton, sans rien écrire.
    for analysis in &analyses[..3] {
        let full = create(&app, analysis, owner).await;
        assert_eq!(full.status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(full.code(), "snapshot_storage_full");
        assert!(full.retry_after().is_none());
    }
    // Le quatrième essai est refusé pour le débit, avant même la question de la place.
    let limited = create(&app, &analyses[3], owner).await;
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(limited.code(), "rate_limited");
    assert!(limited.retry_after().is_some());
    assert_eq!(files(dir.path()), 1, "rien n'est écrit ni évincé");
    // Un autre client, lui, n'a rien dépensé : il est refusé pour la place.
    let other = create(&app, &analyses[3], "192.0.2.201").await;
    assert_eq!(other.code(), "snapshot_storage_full");
}
