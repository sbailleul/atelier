//! `POST /api/analyses` de bout en bout, sur un GitHub simulé, et conformité des réponses au
//! contrat `docs/api/openapi.yaml`. Aucun accès réseau extérieur.

use std::net::SocketAddr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::extract::ConnectInfo;
use axum::http::{HeaderMap, Request, StatusCode, header};
use backend::github::{ApiError, RepoInfo, RepoName, Repository, RepositoryReply};
use backend::{Config, Provider, SnapshotConfig, app};
use serde_json::{Value, json};
use time::OffsetDateTime;
use tokio::sync::Semaphore;
use tower::ServiceExt;

const SHA: &str = "0123456789abcdef0123456789abcdef01234567";

/// Faux GitHub : le comportement dépend du nom du dépôt.
#[derive(Default)]
struct World {
    calls: AtomicUsize,
    /// Les dépôts `gated…` attendent un permis par analyse.
    gate: Gate,
    deadlines: Mutex<Vec<Instant>>,
    /// Dossier des instantanés, qui vit autant que le service.
    dir: Mutex<Option<tempfile::TempDir>>,
}

struct Gate(Semaphore);

impl Default for Gate {
    fn default() -> Self {
        Self(Semaphore::new(0))
    }
}

#[derive(Clone, Default)]
struct Fake(Arc<World>);

impl Fake {
    fn calls(&self) -> usize {
        self.0.calls.load(Ordering::SeqCst)
    }
}

struct Api(Arc<World>);

impl Provider for Fake {
    type Api = Api;

    fn for_analysis(&self, deadline: Instant) -> Api {
        self.0.deadlines.lock().unwrap().push(deadline);
        Api(Arc::clone(&self.0))
    }
}

/// Identifiant factice, stable pour un nom.
fn repo_id(repo: &RepoName) -> u64 {
    repo.full().bytes().fold(0, |id, b| id * 31 + u64::from(b))
}

fn quota(seconds: i64) -> ApiError {
    ApiError::QuotaExhausted {
        reset_at: OffsetDateTime::now_utc() + time::Duration::seconds(seconds),
    }
}

impl Repository for Api {
    async fn repository(&self, repo: &RepoName) -> RepositoryReply {
        self.0.calls.fetch_add(1, Ordering::SeqCst);
        let result = match repo.repo() {
            "missing" => Err(ApiError::NotFound),
            "broken" => Err(ApiError::Unreadable),
            "forbidden" => Err(ApiError::AccessDenied),
            "unauthorized" => Err(ApiError::Unauthorized),
            "quota-soon" => Err(quota(5)),
            "quota-later" => Err(quota(600)),
            "late" => Err(ApiError::DeadlineExceeded),
            "panic" => panic!("fake provider panic"),
            // Ignore l'échéance : seul le délai de secours peut l'arrêter.
            "hang" => {
                tokio::time::sleep(Duration::from_secs(60)).await;
                Err(ApiError::Unreadable)
            }
            name => {
                if name.starts_with("gated") {
                    self.0.gate.0.acquire().await.unwrap().forget();
                }
                Ok(RepoInfo {
                    id: repo_id(repo),
                    name: repo.clone(),
                    default_branch: "main".to_owned(),
                })
            }
        };
        RepositoryReply {
            redirects: 0,
            result,
        }
    }

    async fn resolve_ref(&self, _: &RepoName, _: &str) -> Result<String, ApiError> {
        self.0.calls.fetch_add(1, Ordering::SeqCst);
        Ok(SHA.to_owned())
    }

    async fn list_workflows(&self, repo: &RepoName, _: &str) -> Result<Vec<String>, ApiError> {
        self.0.calls.fetch_add(1, Ordering::SeqCst);
        Ok(match repo.repo() {
            "empty" => Vec::new(),
            "huge" => (0..5).map(|i| format!("w{i}.yml")).collect(),
            _ => vec!["ci.yml".to_owned()],
        })
    }

    async fn read_file(
        &self,
        repo: &RepoName,
        _: &str,
        path: &str,
        _: usize,
    ) -> Result<Vec<u8>, ApiError> {
        self.0.calls.fetch_add(1, Ordering::SeqCst);
        let workflow = "name: CI\njobs:\n  a:\n    steps:\n      - uses: o/dep@v1\n      - uses: docker://alpine\n      - uses: ${{ x }}\n";
        match (repo.repo(), path) {
            // Document de plus de 2 Mio : 1 000 liens de 20 emplacements longs.
            ("huge", _) => {
                let steps: String = (0..4_000)
                    .map(|i| format!("      - uses: docker://image-{}\n", i % 200))
                    .collect();
                Ok(format!("jobs:\n  {}:\n    steps:\n{steps}", "j".repeat(183)).into_bytes())
            }
            // Plus de cibles que la borne de nœuds.
            ("wide", ".github/workflows/ci.yml") => {
                let steps: String = (0..305)
                    .map(|i| format!("      - uses: docker://image-{i}\n"))
                    .collect();
                Ok(format!("jobs:\n  a:\n    steps:\n{steps}").into_bytes())
            }
            (_, ".github/workflows/ci.yml") => Ok(workflow.into()),
            ("dep", _) => Ok("runs:\n  using: node24\n".into()),
            _ => Err(ApiError::NotFound),
        }
    }
}

/// Dépôt dont la dépendance `o/dep` échoue : graphe partiel.
#[derive(Clone)]
struct Partial {
    inner: Fake,
    failure: fn() -> ApiError,
}

struct PartialApi(Api, fn() -> ApiError);

impl Provider for Partial {
    type Api = PartialApi;

    fn for_analysis(&self, deadline: Instant) -> PartialApi {
        PartialApi(self.inner.for_analysis(deadline), self.failure)
    }
}

impl Repository for PartialApi {
    async fn repository(&self, repo: &RepoName) -> RepositoryReply {
        let mut reply = self.0.repository(repo).await;
        if repo.repo() == "dep" {
            reply.result = Err((self.1)());
        }
        reply
    }
    async fn resolve_ref(&self, repo: &RepoName, git_ref: &str) -> Result<String, ApiError> {
        self.0.resolve_ref(repo, git_ref).await
    }
    async fn list_workflows(&self, repo: &RepoName, sha: &str) -> Result<Vec<String>, ApiError> {
        self.0.list_workflows(repo, sha).await
    }
    async fn read_file(
        &self,
        repo: &RepoName,
        sha: &str,
        path: &str,
        max: usize,
    ) -> Result<Vec<u8>, ApiError> {
        self.0.read_file(repo, sha, path, max).await
    }
}

struct Reply {
    status: StatusCode,
    headers: HeaderMap,
    body: Value,
}

impl Reply {
    fn code(&self) -> &str {
        self.body["code"].as_str().unwrap_or("")
    }

    fn retry_after(&self) -> u64 {
        self.headers[header::RETRY_AFTER]
            .to_str()
            .unwrap()
            .parse()
            .unwrap()
    }
}

// --- Contrat ---

fn contract() -> &'static Value {
    static CONTRACT: OnceLock<Value> = OnceLock::new();
    CONTRACT.get_or_init(|| {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../docs/api/openapi.yaml");
        let text = std::fs::read_to_string(path).unwrap();
        let mut doc: Value = serde_saphyr::from_str(&text).unwrap();
        let schemas = doc["components"]["schemas"].clone();
        merge_all_of(&mut doc["components"]["schemas"], &schemas);
        forbid_undeclared_properties(&mut doc["components"]["schemas"]);
        doc
    })
}

/// Fond les parties des `allOf` (`Node`, `AnalysisResponse`) en un seul objet : interdire les
/// champs non décrits dans chaque partie refuserait ceux des autres.
fn merge_all_of(value: &mut Value, schemas: &Value) {
    match value {
        Value::Object(map) => {
            map.values_mut().for_each(|v| merge_all_of(v, schemas));
            let Some(Value::Array(parts)) = map.remove("allOf") else {
                return;
            };
            for mut part in parts {
                if let Some(reference) = part["$ref"].as_str() {
                    let name = reference.strip_prefix("#/components/schemas/").unwrap();
                    part = schemas[name].clone();
                    merge_all_of(&mut part, schemas);
                }
                let Value::Object(part) = part else {
                    panic!("partie d'allOf inattendue : {part}");
                };
                for (key, item) in part {
                    match (map.get_mut(&key), item) {
                        (None, item) => {
                            map.insert(key, item);
                        }
                        (Some(Value::Object(known)), Value::Object(added))
                            if key == "properties" =>
                        {
                            known.extend(added);
                        }
                        (Some(Value::Array(known)), Value::Array(added)) if key == "required" => {
                            known.extend(added);
                        }
                        (Some(known), item) => assert_eq!(*known, item, "allOf : `{key}`"),
                    }
                }
            }
        }
        Value::Array(items) => items.iter_mut().for_each(|v| merge_all_of(v, schemas)),
        _ => {}
    }
}

/// Plus strict que le contrat : un champ non décrit (`Issue.message`, `Problem.detail` mal
/// placé) fait échouer le test.
fn forbid_undeclared_properties(value: &mut Value) {
    match value {
        Value::Object(map) => {
            if map.contains_key("properties") {
                map.insert("additionalProperties".to_owned(), Value::Bool(false));
            }
            map.values_mut().for_each(forbid_undeclared_properties);
        }
        Value::Array(items) => items.iter_mut().for_each(forbid_undeclared_properties),
        _ => {}
    }
}

fn assert_valid(schema: &Value, instance: &Value) {
    let mut root = schema.clone();
    root["components"] = contract()["components"].clone();
    let validator = jsonschema::draft202012::options()
        .should_validate_formats(true)
        .build(&root)
        .unwrap();
    let errors: Vec<String> = validator
        .iter_errors(instance)
        .map(|e| format!("{e} at {}", e.instance_path()))
        .collect();
    assert!(errors.is_empty(), "{errors:?}\n{instance}");
}

/// Statut déclaré, type de contenu, schéma et `Retry-After`.
fn assert_contract(reply: &Reply) {
    let responses = &contract()["paths"]["/api/analyses"]["post"]["responses"];
    let declared = &responses[reply.status.as_str()];
    assert!(
        declared.is_object(),
        "statut non déclaré : {}",
        reply.status
    );
    let content_type = reply.headers[header::CONTENT_TYPE].to_str().unwrap();
    let schema = &declared["content"][content_type]["schema"];
    assert!(schema.is_object(), "{} : {content_type}", reply.status);
    assert_valid(schema, &reply.body);
    assert_eq!(
        reply.headers.contains_key(header::RETRY_AFTER),
        declared["headers"]["Retry-After"].is_object(),
        "Retry-After pour {}",
        reply.status
    );
    if reply.headers.contains_key(header::RETRY_AFTER) {
        assert!(reply.retry_after() >= 1);
    }
    if content_type == "application/problem+json" {
        assert!(reply.body.get("detail").is_none());
        assert_eq!(reply.body["status"], reply.status.as_u16());
        assert!(reply.body["title"].as_str().unwrap().is_ascii());
    }
}

// --- Requêtes ---

fn request() -> axum::http::request::Builder {
    Request::post("/api/analyses")
        .header(header::CONTENT_TYPE, "application/json")
        .extension(ConnectInfo(SocketAddr::from(([10, 0, 0, 1], 5000))))
}

async fn send(app: &Router, request: Request<Body>) -> Reply {
    let response = app.clone().oneshot(request).await.unwrap();
    let (parts, body) = response.into_parts();
    let bytes = to_bytes(body, usize::MAX).await.unwrap();
    let reply = Reply {
        status: parts.status,
        headers: parts.headers,
        body: serde_json::from_slice(&bytes).unwrap(),
    };
    assert_contract(&reply);
    reply
}

fn analysis(url: &str) -> Request<Body> {
    let body = json!({ "repositoryUrl": url }).to_string();
    request().body(Body::from(body)).unwrap()
}

async fn analyze(app: &Router, name: &str) -> Reply {
    send(app, analysis(&format!("https://github.com/o/{name}"))).await
}

async fn analyze_from(app: &Router, name: &str, client: &str) -> Reply {
    let mut request = analysis(&format!("https://github.com/o/{name}"));
    request
        .headers_mut()
        .insert("x-client-ip", client.parse().unwrap());
    send(app, request).await
}

fn service(config: Config) -> (Router, Fake) {
    let fake = Fake::default();
    (app(fake.clone(), config).unwrap(), fake)
}

fn default_service() -> (Router, Fake) {
    service(Config::default())
}

fn trusting() -> (Router, Fake) {
    service(Config {
        trust_client_ip: true,
        ..Config::default()
    })
}

async fn until(condition: impl Fn() -> bool) {
    for _ in 0..500 {
        if condition() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("condition jamais remplie");
}

// --- Tests ---

#[tokio::test]
async fn returns_a_graph_that_matches_the_contract_then_serves_it_from_the_cache() {
    let (app, fake) = default_service();
    let first = analyze(&app, "repo").await;
    assert_eq!(first.status, StatusCode::OK);
    assert_eq!(first.body["nodes"].as_array().unwrap().len(), 4);
    assert_eq!(first.body["source"]["name"], "o/repo");
    assert_eq!(first.body["truncated"], false);
    assert_eq!(first.body["issues"].as_array().unwrap().len(), 1);
    let calls = fake.calls();

    for url in [
        "https://github.com/o/repo/",
        "https://github.com/O/Repo.git",
    ] {
        let again = send(&app, analysis(url)).await;
        assert_eq!(again.body, first.body, "{url}");
    }
    assert_eq!(fake.calls(), calls);
}

#[tokio::test]
async fn the_walk_and_the_client_share_a_deadline_below_thirty_seconds() {
    let (app, fake) = default_service();
    let before = Instant::now();
    analyze(&app, "repo").await;
    let deadline = fake.0.deadlines.lock().unwrap()[0];
    assert!(deadline > before + Duration::from_secs(28));
    assert!(deadline <= Instant::now() + Duration::from_secs(29));
    let config = Config::default();
    assert!(config.deadline < config.backstop);
    assert_eq!(config.backstop, Duration::from_secs(30));
    assert_eq!(config.results_ttl, Duration::from_secs(300));
}

#[tokio::test]
async fn invalid_requests_are_refused_without_calling_github_or_spending_a_token() {
    let (app, fake) = default_service();
    let raw = |body: &str| request().body(Body::from(body.to_owned())).unwrap();
    let valid = r#"{"repositoryUrl":"https://github.com/o/repo"}"#;
    let padded = format!("{valid}{}", " ".repeat(2048));
    for body in [
        "",
        "not json",
        "[]",
        "{}",
        r#"{"repositoryUrl":1}"#,
        r#"{"repositoryUrl":"https://github.com/o/repo","extra":true}"#,
        &padded,
    ] {
        let reply = send(&app, raw(body)).await;
        assert_eq!(
            (reply.status.as_u16(), reply.code()),
            (400, "invalid_request"),
            "{body}"
        );
    }
    for content_type in [None, Some("text/plain")] {
        let mut request = raw(valid);
        match content_type {
            Some(value) => request
                .headers_mut()
                .insert(header::CONTENT_TYPE, value.parse().unwrap()),
            None => request.headers_mut().remove(header::CONTENT_TYPE),
        };
        assert_eq!(send(&app, request).await.code(), "invalid_request");
    }
    for (url, code) in [
        ("https://gitlab.com/o/repo", "unsupported_host"),
        ("https://www.github.com/o/repo", "invalid_repository_url"),
        ("http://github.com/o/repo", "invalid_repository_url"),
        ("https://github.com/o/..", "invalid_repository_url"),
    ] {
        let reply = send(&app, analysis(url)).await;
        assert_eq!((reply.status.as_u16(), reply.code()), (400, code), "{url}");
    }
    assert_eq!(fake.calls(), 0);
    // la rafale de 3 est intacte
    for name in ["a", "b", "c"] {
        assert_eq!(analyze(&app, name).await.status, StatusCode::OK);
    }
}

#[tokio::test]
async fn a_charset_parameter_is_accepted() {
    let (app, _) = default_service();
    let mut request = analysis("https://github.com/o/repo");
    request.headers_mut().insert(
        header::CONTENT_TYPE,
        "Application/JSON; charset=utf-8".parse().unwrap(),
    );
    assert_eq!(send(&app, request).await.status, StatusCode::OK);
}

#[tokio::test]
async fn a_body_that_never_ends_is_dropped() {
    let (app, _) = service(Config {
        body_timeout: Duration::from_millis(100),
        ..Config::default()
    });
    let stream = Body::new(Never);
    let request = request().body(stream).unwrap();
    assert_eq!(send(&app, request).await.code(), "invalid_request");
}

struct Never;

impl axum::body::HttpBody for Never {
    type Data = axum::body::Bytes;
    type Error = std::convert::Infallible;

    fn poll_frame(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Option<Result<http_body::Frame<Self::Data>, Self::Error>>> {
        std::task::Poll::Pending
    }
}

#[tokio::test]
async fn analysis_errors_map_to_problems() {
    let (app, _) = trusting();
    for (index, (name, status, code)) in [
        ("missing", 404, "repository_not_found"),
        ("empty", 422, "no_workflows"),
        ("broken", 502, "provider_error"),
        ("forbidden", 502, "provider_access_denied"),
        ("unauthorized", 502, "provider_error"),
        ("late", 504, "analysis_timeout"),
        ("panic", 500, "internal_error"),
    ]
    .into_iter()
    .enumerate()
    {
        let reply = analyze_from(&app, name, &format!("192.0.2.{index}")).await;
        assert_eq!(
            (reply.status.as_u16(), reply.code()),
            (status, code),
            "{name}"
        );
    }
}

#[tokio::test]
async fn exhausted_quota_has_a_retry_after_of_at_least_sixty_seconds() {
    let (app, _) = default_service();
    let soon = analyze(&app, "quota-soon").await;
    assert_eq!(
        (soon.status.as_u16(), soon.code()),
        (503, "provider_quota_exhausted")
    );
    assert_eq!(soon.retry_after(), 60, "GitHub annonçait 5 s");
    let later = analyze(&app, "quota-later").await;
    assert!(
        (598..=600).contains(&later.retry_after()),
        "{}",
        later.retry_after()
    );
}

#[tokio::test]
async fn the_backstop_answers_when_the_provider_ignores_the_deadline() {
    let (app, _) = service(Config {
        deadline: Duration::from_millis(50),
        backstop: Duration::from_millis(100),
        ..Config::default()
    });
    let started = Instant::now();
    let reply = analyze(&app, "hang").await;
    assert_eq!(
        (reply.status.as_u16(), reply.code()),
        (504, "analysis_timeout")
    );
    assert!(started.elapsed() < Duration::from_secs(5));
}

#[tokio::test]
async fn graphs_cut_by_quota_or_timeout_are_returned_but_not_cached() {
    type Case = (fn() -> ApiError, &'static str);
    let cases: [Case; 2] = [
        (|| quota(600), "quota_exhausted"),
        (|| ApiError::DeadlineExceeded, "timeout"),
    ];
    for (failure, cause) in cases {
        let fake = Fake::default();
        let provider = Partial {
            inner: fake.clone(),
            failure,
        };
        let app = app(provider, Config::default()).unwrap();
        let first = analyze(&app, "repo").await;
        assert_eq!(first.status, StatusCode::OK);
        assert_eq!(first.body["truncationCauses"], json!([cause]));
        let calls = fake.calls();
        analyze(&app, "repo").await;
        assert!(fake.calls() > calls, "{cause} : relancée");
    }
}

#[tokio::test]
async fn a_graph_with_a_refused_reference_is_cached_and_a_refused_token_gives_none() {
    let fake = Fake::default();
    let provider = Partial {
        inner: fake.clone(),
        failure: || ApiError::AccessDenied,
    };
    let denied = app(provider, Config::default()).unwrap();
    let first = analyze(&denied, "repo").await;
    assert_eq!(first.status, StatusCode::OK);
    let nodes = first.body["nodes"].as_array().unwrap();
    let dependency = nodes.iter().find(|n| n["namespace"] == "o/dep").unwrap();
    assert_eq!(dependency["reason"], "access_denied");
    let calls = fake.calls();
    analyze(&denied, "repo").await;
    assert_eq!(fake.calls(), calls);

    let fake = Fake::default();
    let provider = Partial {
        inner: fake.clone(),
        failure: || ApiError::Unauthorized,
    };
    let refused = app(provider, Config::default()).unwrap();
    let first = analyze(&refused, "repo").await;
    assert_eq!(
        (first.status.as_u16(), first.code()),
        (502, "provider_error")
    );
    let calls = fake.calls();
    analyze(&refused, "repo").await;
    assert!(fake.calls() > calls, "une erreur n'est pas gardée");
}

#[tokio::test]
async fn a_node_with_omitted_dependencies_matches_the_contract() {
    let (app, _) = default_service();
    let reply = analyze(&app, "wide").await;
    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.body["truncationCauses"], json!(["node_limit"]));
    assert_eq!(reply.body["nodes"][0]["omittedEdges"], 6);
}

#[tokio::test]
async fn cached_results_expire() {
    let (app, fake) = service(Config {
        results_ttl: Duration::from_millis(100),
        ..Config::default()
    });
    analyze(&app, "repo").await;
    let calls = fake.calls();
    tokio::time::sleep(Duration::from_millis(200)).await;
    analyze(&app, "repo").await;
    assert_eq!(fake.calls(), 2 * calls);
}

#[tokio::test]
async fn a_client_gets_three_analyses_then_429_but_can_still_read_the_cache() {
    let (app, fake) = default_service();
    // une analyse en erreur consomme aussi son jeton
    assert_eq!(analyze(&app, "missing").await.status, StatusCode::NOT_FOUND);
    for name in ["a", "b"] {
        assert_eq!(analyze(&app, name).await.status, StatusCode::OK);
    }
    let calls = fake.calls();
    let limited = analyze(&app, "c").await;
    assert_eq!(
        (limited.status.as_u16(), limited.code()),
        (429, "rate_limited")
    );
    assert!(
        (350..=360).contains(&limited.retry_after()),
        "{}",
        limited.retry_after()
    );
    assert_eq!(fake.calls(), calls);
    assert_eq!(analyze(&app, "a").await.status, StatusCode::OK);
}

#[tokio::test]
async fn client_address_header_counts_only_when_trusted() {
    let (app, _) = default_service();
    for (index, name) in ["a", "b", "c"].into_iter().enumerate() {
        let reply = analyze_from(&app, name, &format!("192.0.2.{index}")).await;
        assert_eq!(reply.status, StatusCode::OK);
    }
    // non fiable : tout vient de la même connexion
    assert_eq!(
        analyze_from(&app, "d", "192.0.2.9").await.status.as_u16(),
        429
    );

    let (app, _) = trusting();
    for name in ["a", "b", "c"] {
        analyze_from(&app, name, "2001:db8:0:1::1").await;
    }
    assert_eq!(
        analyze_from(&app, "d", "2001:db8:0:1::2")
            .await
            .status
            .as_u16(),
        429,
        "même préfixe /64"
    );
    assert_eq!(
        analyze_from(&app, "d", "2001:db8:0:2::1").await.status,
        StatusCode::OK
    );
}

#[tokio::test]
async fn a_fifth_concurrent_analysis_is_busy_and_spends_no_token() {
    let (app, fake) = trusting();
    let running: Vec<_> = (0..4)
        .map(|i| {
            let app = app.clone();
            tokio::spawn(async move {
                analyze_from(&app, &format!("gated{i}"), &format!("192.0.2.{i}")).await
            })
        })
        .collect();
    until(|| fake.calls() == 4).await;

    for _ in 0..5 {
        let busy = analyze_from(&app, "other", "192.0.2.100").await;
        assert_eq!((busy.status.as_u16(), busy.code()), (503, "busy"));
        assert_eq!(busy.retry_after(), 10);
    }
    fake.0.gate.0.add_permits(4);
    for task in running {
        assert_eq!(task.await.unwrap().status, StatusCode::OK);
    }
    for name in ["x", "y", "z"] {
        assert_eq!(
            analyze_from(&app, name, "192.0.2.100").await.status,
            StatusCode::OK
        );
    }
}

#[tokio::test]
async fn closing_the_connection_does_not_stop_the_analysis() {
    let (app, fake) = default_service();
    let waiting = {
        let app = app.clone();
        tokio::spawn(async move { analyze(&app, "gated").await })
    };
    until(|| fake.calls() == 1).await;
    waiting.abort();
    assert!(waiting.await.is_err());

    fake.0.gate.0.add_permits(1);
    // dépôt, ref, liste, ci.yml, puis o/dep : dépôt, ref, action.yml
    until(|| fake.calls() == 7).await;
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(analyze(&app, "gated").await.status, StatusCode::OK);
    assert_eq!(fake.calls(), 7, "servi par le cache");
}

#[tokio::test]
async fn shutdown_does_not_wait_for_a_stuck_request_beyond_the_grace_period() {
    let (router, fake) = default_service();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let server = tokio::spawn(backend::serve(
        listener,
        router,
        async move {
            let _ = stopped.await;
        },
        Duration::from_millis(200),
        backend::ConnectionLimits::default(),
    ));

    let mut stream = tokio::net::TcpStream::connect(address).await.unwrap();
    let body = r#"{"repositoryUrl":"https://github.com/o/gated"}"#;
    let request = format!(
        "POST /api/analyses HTTP/1.1\r\nHost: test\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    tokio::io::AsyncWriteExt::write_all(&mut stream, request.as_bytes())
        .await
        .unwrap();
    until(|| fake.calls() == 1).await;

    let started = Instant::now();
    stop.send(()).unwrap();
    tokio::time::timeout(Duration::from_secs(5), server)
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    assert!(started.elapsed() >= Duration::from_millis(200));
}

/// Une configuration avec partage : le dossier est confié à `fake`, qui le garde tant que le
/// service tourne.
fn with_directory(fake: &Fake) -> Config {
    let dir = tempfile::tempdir().unwrap();
    let config = Config {
        snapshots: Some(SnapshotConfig::new(dir.path())),
        ..Config::default()
    };
    *fake.0.dir.lock().unwrap() = Some(dir);
    config
}

fn sharing() -> (Router, Fake) {
    let fake = Fake::default();
    let config = with_directory(&fake);
    (app(fake.clone(), config).unwrap(), fake)
}

#[tokio::test]
async fn without_sharing_no_analysis_id_is_issued() {
    assert!(!Config::default().sharing());
    assert_eq!(Config::default().reserve_ttl, Duration::from_secs(3600));
    let (app, _) = default_service();
    for _ in 0..2 {
        assert!(analyze(&app, "repo").await.body.get("analysisId").is_none());
    }
}

/// Le contrat vérifie la forme de l'identifiant (`OpaqueId`) à chaque réponse.
#[tokio::test]
async fn with_sharing_each_analysis_has_its_id_and_the_cache_keeps_it() {
    let (app, fake) = sharing();
    let first = analyze(&app, "repo").await;
    let id = first.body["analysisId"].as_str().unwrap().to_owned();
    let calls = fake.calls();
    assert_eq!(analyze(&app, "repo").await.body, first.body);
    assert_eq!(fake.calls(), calls);
    let other = analyze(&app, "other").await;
    assert_ne!(other.body["analysisId"].as_str().unwrap(), id);

    // Hors `analysisId` et date, le même document que sans partage.
    let (plain, _) = default_service();
    let mut expected = analyze(&plain, "repo").await.body;
    let mut document = first.body.clone();
    document.as_object_mut().unwrap().remove("analysisId");
    expected["generatedAt"] = document["generatedAt"].clone();
    assert_eq!(document, expected);
}

#[tokio::test]
async fn a_graph_cut_by_quota_can_be_shared_too() {
    let provider = Partial {
        inner: Fake::default(),
        failure: || quota(600),
    };
    let config = with_directory(&provider.inner);
    let app = app(provider, config).unwrap();
    let first = analyze(&app, "repo").await;
    let second = analyze(&app, "repo").await;
    assert!(first.body["analysisId"].is_string());
    assert!(second.body["analysisId"].is_string());
    assert_ne!(first.body["analysisId"], second.body["analysisId"]);
}

#[tokio::test]
async fn a_document_too_large_for_a_snapshot_has_no_analysis_id() {
    let (app, _) = sharing();
    for _ in 0..2 {
        let reply = analyze(&app, "huge").await;
        assert_eq!(reply.status, StatusCode::OK);
        assert!(reply.body.to_string().len() > 2 * 1024 * 1024);
        assert!(reply.body.get("analysisId").is_none());
    }
}

#[test]
fn accepted_urls_follow_the_request_schema() {
    let schema = json!({ "$ref": "#/components/schemas/AnalysisRequest" });
    for url in [
        "https://github.com/o/repo",
        "https://github.com/o/repo.git/",
    ] {
        assert_valid(&schema, &json!({ "repositoryUrl": url }));
        assert!(backend::github::parse_repository_url(url).is_ok());
    }
}

/// Garde du test de contrat : il doit bien refuser ce qui s'écarte du schéma.
#[test]
fn the_contract_check_rejects_deviations() {
    let node = json!({
        "id": "n", "kind": "action", "name": "a", "entrypoint": false,
        "status": "failed", "reason": "unreadable"
    });
    let graph = json!({
        "schemaVersion": 1,
        "source": {
            "provider": "github", "name": "o/r", "url": "https://github.com/o/r",
            "branch": "main", "revision": SHA
        },
        "generatedAt": "2026-01-01T00:00:00Z",
        "truncated": false, "truncationCauses": [],
        "summary": {
            "workflows": 0, "dependencies": 0, "missing": 0,
            "omitted": { "entrypoints": 0, "dependencies": 0, "edges": 0 }
        },
        "nodes": [node], "edges": [], "issues": []
    });
    // Valides tels quels : les refus ci-dessous viennent bien de l'écart introduit.
    let with = |base: &Value, key: &str, value: Value| {
        let mut changed = base.clone();
        changed[key] = value;
        changed
    };
    let without = |base: &Value, key: &str| {
        let mut changed = base.clone();
        changed.as_object_mut().unwrap().remove(key);
        changed
    };
    for (schema, instance) in [("Node", &node), ("AnalysisResponse", &graph)] {
        let schema = json!({ "$ref": format!("#/components/schemas/{schema}") });
        assert_valid(&schema, instance);
    }
    for (schema, instance) in [
        ("Node", with(&node, "extra", json!(true))),
        ("Node", with(&node, "status", json!("unknown"))),
        ("Node", without(&node, "status")),
        ("Node", without(&node, "id")),
        ("AnalysisResponse", with(&graph, "extra", json!(true))),
        ("AnalysisResponse", with(&graph, "analysisId", json!("x"))),
        ("AnalysisResponse", with(&graph, "schemaVersion", json!(2))),
        ("AnalysisResponse", without(&graph, "nodes")),
        ("Graph", with(&graph, "analysisId", json!("0".repeat(32)))),
        ("Issue", json!({ "code": "timeout", "message": "x" })),
        (
            "Problem",
            json!({ "title": "t", "status": 400, "code": "nope" }),
        ),
        ("Problem", json!({ "status": 400, "code": "busy" })),
    ] {
        let schema = json!({ "$ref": format!("#/components/schemas/{schema}") });
        let result = std::panic::catch_unwind(|| assert_valid(&schema, &instance));
        assert!(result.is_err(), "{instance}");
    }
}
