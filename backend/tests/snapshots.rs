//! `POST /api/snapshots` et `GET /api/snapshots/{snapshotId}` de bout en bout, sur un GitHub
//! simulé et un dossier temporaire, et conformité des réponses au contrat
//! `docs/api/openapi.yaml`. Aucun accès réseau extérieur.

use std::path::Path;
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::{HeaderMap, Method, Request, StatusCode, header};
use backend::github::{ApiError, RepoInfo, RepoName, Repository, RepositoryReply};
use backend::{Config, Provider, SnapshotConfig, StartupError, app};
use serde_json::{Value, json};
use tempfile::TempDir;
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;
use tower::ServiceExt;

const SHA: &str = "0123456789abcdef0123456789abcdef01234567";
/// Le client qui partage.
const OWNER: &str = "192.0.2.200";

/// Faux GitHub : tout dépôt existe et contient un workflow.
#[derive(Clone, Default)]
struct Fake;

impl Provider for Fake {
    type Api = Fake;

    fn for_analysis(&self, _: Instant) -> Fake {
        Fake
    }
}

impl Repository for Fake {
    async fn repository(&self, repo: &RepoName) -> RepositoryReply {
        RepositoryReply {
            redirects: 0,
            result: Ok(RepoInfo {
                // Les dépôts de la fixture figée gardent leurs identifiants : la lecture les
                // revérifie.
                id: match repo.full().as_str() {
                    "example-org/example-repo" => 1234,
                    "example-org/shared" => 5678,
                    _ => u64::try_from(repo.repo().len()).unwrap(),
                },
                name: repo.clone(),
                default_branch: "main".to_owned(),
            }),
        }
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

/// Un service qui partage, dans un dossier temporaire que `Shared` garde.
struct Shared {
    app: Router,
    dir: TempDir,
}

fn config(dir: &Path) -> Config {
    Config {
        // Chaque requête de test dit qui elle est : analyses et créations sont comptées à part.
        trust_client_ip: true,
        snapshots: Some(SnapshotConfig::new(dir)),
        ..Config::default()
    }
}

fn shared() -> Shared {
    shared_with(|_, _| {})
}

/// `tune` règle la configuration, et prépare le dossier avant son ouverture.
fn shared_with(tune: impl FnOnce(&mut Config, &Path)) -> Shared {
    let dir = tempfile::tempdir().unwrap();
    let mut config = config(dir.path());
    tune(&mut config, dir.path());
    Shared {
        app: app(Fake, config).unwrap(),
        dir,
    }
}

fn unshared() -> Router {
    app(Fake, Config::default()).unwrap()
}

// --- Contrat ---

fn contract() -> &'static Value {
    static CONTRACT: OnceLock<Value> = OnceLock::new();
    CONTRACT.get_or_init(|| {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../docs/api/openapi.yaml");
        serde_saphyr::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    })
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

/// Statut déclaré, type de contenu, schéma, `Retry-After` et `Cache-Control` de la lecture.
fn assert_contract(method: &Method, path: &str, reply: &Reply) {
    let operation = &contract()["paths"][path][method.as_str().to_ascii_lowercase()];
    let declared = &operation["responses"][reply.status.as_str()];
    assert!(
        declared.is_object(),
        "statut non déclaré : {}",
        reply.status
    );
    let content_type = reply.headers[header::CONTENT_TYPE].to_str().unwrap();
    let schema = &declared["content"][content_type]["schema"];
    assert!(schema.is_object(), "{} : {content_type}", reply.status);
    assert_valid(schema, &reply.json());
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
    if content_type == "application/problem+json" {
        assert!(reply.json().get("detail").is_none());
    }
}

// --- Requêtes ---

async fn send(app: &Router, request: Request<Body>) -> Reply {
    let response = app.clone().oneshot(request).await.unwrap();
    let (parts, body) = response.into_parts();
    Reply {
        status: parts.status,
        headers: parts.headers,
        body: to_bytes(body, usize::MAX).await.unwrap().to_vec(),
    }
}

/// Analyse `o/<name>` pour `client` ; rend l'`analysisId`.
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

fn post_raw(client: &str, content_type: &str, body: Vec<u8>) -> Request<Body> {
    Request::post("/api/snapshots")
        .header(header::CONTENT_TYPE, content_type)
        .header("x-client-ip", client)
        .body(Body::from(body))
        .unwrap()
}

/// Crée le lien de l'analyse `analysis_id`, vérifié contre le contrat.
async fn create(app: &Router, analysis_id: &str, client: &str) -> Reply {
    let body = json!({ "analysisId": analysis_id })
        .to_string()
        .into_bytes();
    let reply = send(app, post_raw(client, "application/json", body)).await;
    assert_contract(&Method::POST, "/api/snapshots", &reply);
    reply
}

async fn read(app: &Router, id: &str) -> Reply {
    let request = Request::get(format!("/api/snapshots/{id}"))
        .body(Body::empty())
        .unwrap();
    let reply = send(app, request).await;
    assert_contract(&Method::GET, "/api/snapshots/{snapshotId}", &reply);
    reply
}

fn id_of(reply: &Reply) -> String {
    reply.json()["id"].as_str().unwrap().to_owned()
}

fn date(value: &Value) -> OffsetDateTime {
    OffsetDateTime::parse(value.as_str().unwrap(), &Rfc3339).unwrap()
}

fn files(dir: &Path) -> Vec<std::path::PathBuf> {
    std::fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect()
}

// --- Création ---

#[tokio::test]
async fn a_snapshot_is_created_then_read_back_unchanged() {
    let Shared { app, dir } = shared();
    let analysis = analyze(&app, "repo", OWNER).await;
    let created = create(&app, &analysis, OWNER).await;
    assert_eq!(created.status, StatusCode::CREATED);
    let reference = created.json();
    let id = id_of(&created);
    assert_eq!(id.len(), 32);
    assert_ne!(id, analysis, "deux identifiants distincts");
    assert_eq!(
        date(&reference["expiresAt"]) - date(&reference["createdAt"]),
        time::Duration::days(90)
    );
    assert_eq!(files(dir.path()).len(), 1);

    let read = read(&app, &id).await;
    assert_eq!(read.status, StatusCode::OK);
    assert_eq!(read.headers[header::CACHE_CONTROL], "no-store");
    assert_eq!(read.headers[header::CONTENT_TYPE], "application/json");
    let snapshot = read.json();
    assert_eq!(snapshot["id"], reference["id"]);
    assert_eq!(snapshot["createdAt"], reference["createdAt"]);
    assert_eq!(snapshot["expiresAt"], reference["expiresAt"]);
    assert!(snapshot["graph"].get("analysisId").is_none());
    assert!(!String::from_utf8_lossy(&read.body).contains("analysisId"));
    assert_eq!(snapshot["graph"]["source"]["name"], "o/repo");
    assert_eq!(snapshot["graph"]["schemaVersion"], 1);
}

#[tokio::test]
async fn the_snapshot_holds_the_graph_the_analysis_returned() {
    let Shared { app, dir: _dir } = shared();
    let body = json!({ "repositoryUrl": "https://github.com/o/repo" });
    let request = Request::post("/api/analyses")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let mut analysis = send(&app, request).await.json();
    let analysis_id = analysis.as_object_mut().unwrap().remove("analysisId");
    let created = create(&app, analysis_id.unwrap().as_str().unwrap(), OWNER).await;
    let read = read(&app, &id_of(&created)).await;
    assert_eq!(read.json()["graph"], analysis);
}

#[tokio::test]
async fn sharing_the_same_analysis_again_returns_the_same_link_without_spending_a_token() {
    let Shared { app, dir } = shared();
    let analysis = analyze(&app, "repo", OWNER).await;
    let first = create(&app, &analysis, OWNER).await;
    assert_eq!(first.status, StatusCode::CREATED);
    // La rafale est de 3 : six demandes de plus passent, aucune n'est comptée.
    for _ in 0..6 {
        let again = create(&app, &analysis, OWNER).await;
        assert_eq!(again.status, StatusCode::OK);
        assert_eq!(again.json(), first.json(), "même échéance, même lien");
    }
    assert_eq!(files(dir.path()).len(), 1);
    // Deux jetons restent : deux autres analyses se partagent encore.
    for name in ["a", "b"] {
        let other = analyze(&app, name, "192.0.2.9").await;
        assert_eq!(
            create(&app, &other, OWNER).await.status,
            StatusCode::CREATED
        );
    }
}

#[tokio::test]
async fn simultaneous_creations_of_one_analysis_make_one_snapshot() {
    let Shared { app, dir } = shared();
    let analysis = analyze(&app, "repo", OWNER).await;
    let replies = create_simultaneously(&app, &analysis).await;
    let created = replies
        .iter()
        .filter(|r| r.status == StatusCode::CREATED)
        .count();
    assert_eq!(created, 1);
    assert!(replies.iter().all(|r| r.status.is_success()));
    assert!(replies.iter().all(|r| id_of(r) == id_of(&replies[0])));
    assert_eq!(files(dir.path()).len(), 1);
}

/// Huit demandes en même temps, chacune dans sa tâche.
async fn create_simultaneously(app: &Router, analysis: &str) -> Vec<Reply> {
    let tasks: Vec<_> = (0..8)
        .map(|_| {
            let (app, analysis) = (app.clone(), analysis.to_owned());
            tokio::spawn(async move { create(&app, &analysis, OWNER).await })
        })
        .collect();
    let mut replies = Vec::new();
    for task in tasks {
        replies.push(task.await.unwrap());
    }
    replies
}

#[tokio::test]
async fn a_snapshot_that_has_disappeared_is_created_again() {
    let Shared { app, dir } = shared();
    let analysis = analyze(&app, "repo", OWNER).await;
    let first = create(&app, &analysis, OWNER).await;
    for file in files(dir.path()) {
        std::fs::remove_file(file).unwrap();
    }
    let second = create(&app, &analysis, OWNER).await;
    assert_eq!(second.status, StatusCode::CREATED);
    assert_ne!(id_of(&second), id_of(&first));
    assert_eq!(
        read(&app, &id_of(&first)).await.status,
        StatusCode::NOT_FOUND
    );
    assert_eq!(read(&app, &id_of(&second)).await.status, StatusCode::OK);
}

#[tokio::test]
async fn an_unknown_analysis_is_expired_and_so_is_everything_when_sharing_is_off() {
    let Shared { app, dir: _dir } = shared();
    let unknown = "0f3a9c1e5b7d42688a0c4e2f9b1d6a37";
    let reply = create(&app, unknown, OWNER).await;
    assert_eq!(reply.status, StatusCode::NOT_FOUND);
    assert_eq!(reply.code(), "analysis_expired");

    // Partage éteint : aucun `analysisId`, donc rien à créer ; mais le corps est validé d'abord.
    let off = unshared();
    let body = json!({ "repositoryUrl": "https://github.com/o/repo" });
    let request = Request::post("/api/analyses")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    assert!(send(&off, request).await.json().get("analysisId").is_none());
    let reply = create(&off, unknown, OWNER).await;
    assert_eq!(reply.status, StatusCode::NOT_FOUND);
    assert_eq!(reply.code(), "analysis_expired");
    let malformed = send(&off, post_raw(OWNER, "application/json", b"{}".to_vec())).await;
    assert_eq!(malformed.status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn an_analysis_older_than_the_reserve_is_expired() {
    let Shared { app, dir: _dir } =
        shared_with(|config, _| config.reserve_ttl = Duration::from_millis(50));
    let analysis = analyze(&app, "repo", OWNER).await;
    tokio::time::sleep(Duration::from_millis(150)).await;
    let reply = create(&app, &analysis, OWNER).await;
    assert_eq!(reply.status, StatusCode::NOT_FOUND);
    assert_eq!(reply.code(), "analysis_expired");
}

#[tokio::test]
async fn a_request_that_is_not_what_the_contract_says_is_invalid() {
    let Shared { app, dir: _dir } = shared();
    let good = "0f3a9c1e5b7d42688a0c4e2f9b1d6a37";
    let object = |value: Value| value.to_string().into_bytes();
    let cases: Vec<(&str, Vec<u8>)> = vec![
        ("application/json", Vec::new()),
        ("application/json", b"not json".to_vec()),
        ("application/json", b"[]".to_vec()),
        ("application/json", object(json!({}))),
        ("application/json", object(json!({ "analysisId": 7 }))),
        ("application/json", object(json!({ "analysisId": null }))),
        ("application/json", object(json!({ "analysisId": "" }))),
        (
            "application/json",
            object(json!({ "analysisId": &good[1..] })),
        ),
        (
            "application/json",
            object(json!({ "analysisId": format!("{good}0") })),
        ),
        (
            "application/json",
            object(json!({ "analysisId": good.to_uppercase() })),
        ),
        (
            "application/json",
            object(json!({ "analysisId": "../".repeat(11) })),
        ),
        (
            "application/json",
            object(json!({ "analysisId": good, "graph": {} })),
        ),
        ("text/plain", object(json!({ "analysisId": good }))),
        ("application/json", vec![b' '; 2 * 1024 + 1]),
    ];
    for (content_type, body) in cases {
        let reply = send(&app, post_raw(OWNER, content_type, body.clone())).await;
        assert_eq!(reply.status, StatusCode::BAD_REQUEST, "{body:?}");
        assert_eq!(reply.code(), "invalid_request");
        assert_contract(&Method::POST, "/api/snapshots", &reply);
    }
    // Un corps sans type de contenu.
    let request = Request::post("/api/snapshots")
        .body(Body::from(object(json!({ "analysisId": good }))))
        .unwrap();
    assert_eq!(send(&app, request).await.status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn validation_comes_before_the_reserve_and_the_reserve_before_the_rate_limit() {
    let Shared { app, dir: _dir } = shared();
    // Le client épuise sa rafale.
    for name in ["a", "b", "c"] {
        let analysis = analyze(&app, name, "192.0.2.1").await;
        assert_eq!(
            create(&app, &analysis, OWNER).await.status,
            StatusCode::CREATED
        );
    }
    let unknown = "0f3a9c1e5b7d42688a0c4e2f9b1d6a37";
    // Analyse inconnue : `analysis_expired`, pas `rate_limited`.
    assert_eq!(
        create(&app, unknown, OWNER).await.code(),
        "analysis_expired"
    );
    // Corps invalide : `invalid_request`, pas `rate_limited`.
    let invalid = send(&app, post_raw(OWNER, "application/json", b"{}".to_vec())).await;
    assert_eq!(invalid.code(), "invalid_request");
}

// --- Limites ---

#[tokio::test]
async fn a_client_may_create_three_links_at_once_then_one_every_six_minutes() {
    let Shared { app, dir } = shared();
    let mut analyses = Vec::new();
    for name in ["a", "b", "c", "d"] {
        // Chaque analyse vient d'un client différent : seules les créations sont comptées.
        analyses.push(
            analyze(
                &app,
                name,
                &format!("192.0.2.{}", name.len() + analyses.len()),
            )
            .await,
        );
    }
    for analysis in &analyses[..3] {
        assert_eq!(
            create(&app, analysis, OWNER).await.status,
            StatusCode::CREATED
        );
    }
    let limited = create(&app, &analyses[3], OWNER).await;
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(limited.code(), "rate_limited");
    assert!((355..=360).contains(&limited.retry_after().unwrap()));
    assert_eq!(files(dir.path()).len(), 3, "rien n'est écrit");
    // Un autre client n'est pas limité, et le lien déjà créé se redonne sans compter.
    assert_eq!(
        create(&app, &analyses[3], "192.0.2.77").await.status,
        StatusCode::CREATED
    );
    assert_eq!(
        create(&app, &analyses[0], OWNER).await.status,
        StatusCode::OK
    );
}

#[tokio::test]
async fn a_full_volume_refuses_new_links_and_evicts_nothing() {
    let Shared { app, dir } = shared_with(|config, dir| {
        config.snapshots.as_mut().unwrap().max_total_mib = 1;
        // Un fichier d'un Mio, qui n'est pas un instantané lisible : il occupe le volume.
        let filler = dir.join(format!("{}.json", "ab".repeat(16)));
        std::fs::write(filler, vec![b'x'; 1024 * 1024 - 1]).unwrap();
    });
    let analysis = analyze(&app, "repo", OWNER).await;
    let full = create(&app, &analysis, OWNER).await;
    assert_eq!(full.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(full.code(), "snapshot_storage_full");
    assert!(full.retry_after().is_none());
    assert_eq!(files(dir.path()).len(), 1, "rien n'est évincé ni écrit");
}

// --- Lecture ---

#[tokio::test]
async fn a_link_that_does_not_exist_gets_the_same_answer_whatever_the_reason() {
    let Shared { app, dir: _dir } = shared();
    let unknown = "0f3a9c1e5b7d42688a0c4e2f9b1d6a37";
    let reference = read(&app, unknown).await;
    assert_eq!(reference.status, StatusCode::NOT_FOUND);
    assert_eq!(reference.code(), "snapshot_not_found");
    for id in [
        "0",
        "0f3a9c1e5b7d42688a0c4e2f9b1d6a3",
        "0f3a9c1e5b7d42688a0c4e2f9b1d6a370",
        "0F3A9C1E5B7D42688A0C4E2F9B1D6A37",
        "..%2f..%2f..%2f..%2f..%2f..%2fetc%2fpasswd",
        "%2e%2e",
        "0f3a9c1e5b7d42688a0c4e2f9b1d6a3%C3%A9",
    ] {
        let reply = read(&app, id).await;
        assert_eq!(reply.status, reference.status, "{id}");
        assert_eq!(reply.body, reference.body, "{id}");
        assert_eq!(reply.headers, reference.headers, "{id}");
    }
    // Le partage éteint répond de même.
    let off = unshared();
    let reply = read(&off, unknown).await;
    assert_eq!(reply.status, reference.status);
    assert_eq!(reply.body, reference.body);
}

#[tokio::test]
async fn reading_does_not_move_the_expiry_and_needs_no_client_address() {
    let Shared { app, dir: _dir } = shared();
    let analysis = analyze(&app, "repo", OWNER).await;
    let created = create(&app, &analysis, OWNER).await;
    for _ in 0..12 {
        // Sans adresse, au-delà de la rafale de dix : seule la première lecture a demandé GitHub,
        // les suivantes sont servies par les constats et ne comptent pas.
        let reply = read(&app, &id_of(&created)).await;
        assert_eq!(reply.status, StatusCode::OK);
        assert_eq!(reply.json()["expiresAt"], created.json()["expiresAt"]);
    }
}

#[tokio::test]
async fn an_unreadable_snapshot_is_an_internal_error_and_the_file_stays() {
    let Shared { app, dir } = shared();
    let analysis = analyze(&app, "repo", OWNER).await;
    let id = id_of(&create(&app, &analysis, OWNER).await);
    let path = dir.path().join(format!("{id}.json"));
    std::fs::write(&path, "{ not json").unwrap();
    let reply = read(&app, &id).await;
    assert_eq!(reply.status, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(reply.code(), "internal_error");
    assert!(path.exists());
    assert!(!String::from_utf8_lossy(&reply.body).contains(&id));

    std::fs::write(&path, r#"{"formatVersion":9}"#).unwrap();
    assert_eq!(
        read(&app, &id).await.status,
        StatusCode::INTERNAL_SERVER_ERROR
    );
    assert!(path.exists());
}

#[tokio::test]
async fn an_expired_snapshot_is_gone() {
    // Un fichier écrit par une version antérieure, échu : l'ouverture le purge.
    let Shared { app, dir } = shared_with(|_, dir| {
        let id = "cd".repeat(16);
        let file = json!({
            "formatVersion": 1,
            "createdAt": "2020-01-01T00:00:00Z",
            "expiresAt": "2020-04-01T00:00:00Z",
            "repositories": [],
            "graph": { "schemaVersion": 1 }
        });
        std::fs::write(dir.join(format!("{id}.json")), file.to_string()).unwrap();
    });
    let reply = read(&app, &"cd".repeat(16)).await;
    assert_eq!(reply.status, StatusCode::NOT_FOUND);
    assert_eq!(reply.code(), "snapshot_not_found");
    assert!(files(dir.path()).is_empty());
}

// --- Démarrage ---

#[tokio::test]
async fn a_snapshot_written_by_the_stored_format_v1_fixture_is_served() {
    let fixture = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/snapshot-v1.json"
    );
    let Shared { app, dir: _dir } = shared_with(|_, dir| {
        // Les dates de la fixture sont celles d'un jour de décembre 2026 : elle serait échue
        // un jour. Seules elles changent ; le reste du fichier est relu tel quel.
        let mut stored: Value =
            serde_json::from_str(&std::fs::read_to_string(fixture).unwrap()).unwrap();
        let now = OffsetDateTime::now_utc();
        stored["createdAt"] = json!(now.format(&Rfc3339).unwrap());
        stored["expiresAt"] = json!((now + time::Duration::days(90)).format(&Rfc3339).unwrap());
        std::fs::write(
            dir.join(format!("{}.json", "ef".repeat(16))),
            stored.to_string(),
        )
        .unwrap();
    });
    let reply = read(&app, &"ef".repeat(16)).await;
    assert_eq!(
        reply.status,
        StatusCode::OK,
        "{}",
        String::from_utf8_lossy(&reply.body)
    );
    assert_eq!(reply.json()["graph"]["schemaVersion"], 1);
}

#[tokio::test]
async fn an_unusable_directory_stops_the_start() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("missing");
    let result = app(Fake, config(&missing));
    assert!(matches!(result, Err(StartupError::Snapshots(_))));

    let file = dir.path().join("file");
    std::fs::write(&file, "").unwrap();
    assert!(app(Fake, config(&file)).is_err());
}

#[test]
fn sharing_needs_a_runtime_for_the_hourly_purge() {
    let dir = tempfile::tempdir().unwrap();
    assert!(matches!(
        app(Fake, config(dir.path())),
        Err(StartupError::NoRuntime)
    ));
    // Sans partage, rien à purger : aucun runtime n'est nécessaire.
    assert!(app(Fake, Config::default()).is_ok());
}

#[tokio::test]
async fn the_hourly_purge_is_started_by_the_service() {
    // Un fichier qui n'est plus là : la purge l'oublie ; ici, un retrait à la main suffit à la
    // voir passer, par la place qu'il rend.
    let Shared { app, dir } = shared_with(|config, dir| {
        config.purge_period = Duration::from_millis(20);
        config.snapshots.as_mut().unwrap().max_total_mib = 1;
        let filler = dir.join(format!("{}.json", "ab".repeat(16)));
        std::fs::write(filler, vec![b'x'; 1024 * 1024 - 1]).unwrap();
    });
    let analysis = analyze(&app, "repo", OWNER).await;
    assert_eq!(
        create(&app, &analysis, OWNER).await.code(),
        "snapshot_storage_full"
    );
    std::fs::remove_file(dir.path().join(format!("{}.json", "ab".repeat(16)))).unwrap();
    // Sans purge, le volume resterait compté plein : rien ne lirait ce fichier. Un seul essai,
    // car chacun coûte un jeton de débit.
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert_eq!(
        create(&app, &analysis, OWNER).await.status,
        StatusCode::CREATED
    );
}
