//! Ce que la réserve garde d'une analyse, vu de la route.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

use axum::Router;
use axum::routing::post;
use serde_json::{Value, json};
use tower::ServiceExt;

use super::reserve::PendingAnalysis;
use super::*;
use crate::github::{ApiError, RepoInfo, Repository, RepositoryReply};

#[derive(Clone, Default)]
struct Fake {
    calls: Arc<AtomicUsize>,
    /// Le quota est atteint avant la dépendance : graphe partiel, hors du cache.
    quota_on_dependency: bool,
    /// GitHub redirige `example-org/dep` vers son nouveau nom.
    dependency_renamed: bool,
}

impl Provider for Fake {
    type Api = Fake;

    fn for_analysis(&self, _: Instant) -> Fake {
        self.clone()
    }
}

impl Repository for Fake {
    async fn repository(&self, repo: &RepoName) -> RepositoryReply {
        self.calls.fetch_add(1, Ordering::SeqCst);
        let result = if self.quota_on_dependency && repo.repo() == "dep" {
            Err(ApiError::QuotaExhausted {
                reset_at: OffsetDateTime::now_utc() + time::Duration::minutes(10),
            })
        } else {
            Ok(RepoInfo {
                id: if repo.repo() == "dep" { 2 } else { 1 },
                name: if self.dependency_renamed && repo.repo() == "dep" {
                    RepoName::new("example-org", "renamed-dep").unwrap()
                } else {
                    repo.clone()
                },
                default_branch: "main".to_owned(),
            })
        };
        RepositoryReply {
            redirects: 0,
            result,
        }
    }

    async fn resolve_ref(&self, _: &RepoName, _: &str) -> Result<String, ApiError> {
        Ok("0123456789abcdef0123456789abcdef01234567".to_owned())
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
        Ok(if repo.repo().ends_with("dep") {
            "runs:\n  using: node24\n".into()
        } else {
            "jobs:\n  a:\n    steps:\n      - uses: example-org/dep@v1\n".into()
        })
    }
}

fn sharing(provider: Fake) -> (Router, Arc<Service<Fake>>, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let config = Config {
        snapshots: Some(SnapshotConfig::new(dir.path())),
        ..Config::default()
    };
    let service = Arc::new(Service::new(provider, config).unwrap());
    let app = Router::new()
        .route("/api/analyses", post(create_analysis::<Fake>))
        .with_state(Arc::clone(&service));
    (app, service, dir)
}

/// Rend l'`analysisId` et le reste du document.
async fn analyze_repository(app: &Router) -> (AnalysisId, Value) {
    let body = json!({ "repositoryUrl": "https://github.com/example-org/example-repo" });
    let request = Request::post("/api/analyses")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    let mut document: Value = serde_json::from_slice(&bytes).unwrap();
    let id = document.as_object_mut().unwrap().remove("analysisId");
    (
        AnalysisId::from_hex(id.unwrap().as_str().unwrap()),
        document,
    )
}

fn pending(service: &Service<Fake>, id: AnalysisId) -> Option<Arc<PendingAnalysis>> {
    service.reserve.as_ref().unwrap().get(id)
}

fn repositories(pending: &PendingAnalysis) -> Vec<(String, u64)> {
    pending
        .repositories
        .iter()
        .map(|r| (r.name.full(), r.id))
        .collect()
}

#[tokio::test]
async fn the_reserve_keeps_the_document_without_its_id_and_the_public_repositories() {
    let (app, service, _dir) = sharing(Fake::default());
    let (id, document) = analyze_repository(&app).await;
    let kept = pending(&service, id).unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&kept.document).unwrap(),
        document
    );
    assert_eq!(
        repositories(&kept),
        [
            ("example-org/example-repo".to_owned(), 1),
            ("example-org/dep".to_owned(), 2)
        ]
    );
}

#[tokio::test]
async fn a_cached_result_puts_an_evicted_analysis_back() {
    let provider = Fake::default();
    let calls = Arc::clone(&provider.calls);
    let (app, service, _dir) = sharing(provider);
    let (id, document) = analyze_repository(&app).await;
    let before = calls.load(Ordering::SeqCst);
    service.reserve.as_ref().unwrap().forget(id);
    assert!(pending(&service, id).is_none());

    assert_eq!(analyze_repository(&app).await, (id, document));
    assert_eq!(calls.load(Ordering::SeqCst), before, "servi par le cache");
    assert!(pending(&service, id).is_some());
}

#[tokio::test]
async fn the_reserve_keeps_a_graph_that_the_results_cache_refuses() {
    let (app, service, _dir) = sharing(Fake {
        quota_on_dependency: true,
        ..Fake::default()
    });
    let (id, document) = analyze_repository(&app).await;
    assert_eq!(document["truncationCauses"], json!(["quota_exhausted"]));
    assert!(service.results.get("example-org/example-repo").is_none());
    let kept = pending(&service, id).unwrap();
    assert_eq!(
        repositories(&kept),
        [("example-org/example-repo".to_owned(), 1)]
    );
}

#[tokio::test]
async fn the_reserve_records_the_canonical_name_and_the_numeric_id() {
    let (app, service, _dir) = sharing(Fake {
        dependency_renamed: true,
        ..Fake::default()
    });
    let (id, _) = analyze_repository(&app).await;
    let kept = pending(&service, id).unwrap();
    assert_eq!(
        repositories(&kept),
        [
            ("example-org/example-repo".to_owned(), 1),
            ("example-org/renamed-dep".to_owned(), 2)
        ],
        "le nom renvoyé par GitHub, pas celui du fichier analysé"
    );
}

#[tokio::test]
async fn without_sharing_nothing_is_kept_and_no_id_is_issued() {
    let service = Arc::new(Service::new(Fake::default(), Config::default()).unwrap());
    assert!(service.reserve.is_none());
    let app = Router::new()
        .route("/api/analyses", post(create_analysis::<Fake>))
        .with_state(service);
    let body = json!({ "repositoryUrl": "https://github.com/example-org/example-repo" });
    for _ in 0..2 {
        // La seconde réponse vient du cache des résultats.
        let request = Request::post("/api/analyses")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        let response = app.clone().oneshot(request).await.unwrap();
        assert_eq!(response.status(), 200);
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let document: Value = serde_json::from_slice(&bytes).unwrap();
        assert!(document.get("analysisId").is_none());
        assert!(!String::from_utf8_lossy(&bytes).contains("analysisId"));
    }
}

#[tokio::test]
async fn the_purge_task_stops_with_the_service_and_needs_sharing() {
    let off = Service::new(Fake::default(), Config::default()).unwrap();
    assert!(off.spawn_purge().is_none());

    let dir = tempfile::tempdir().unwrap();
    let config = Config {
        snapshots: Some(SnapshotConfig::new(dir.path())),
        purge_period: Duration::from_millis(10),
        ..Config::default()
    };
    let service = Service::new(Fake::default(), config).unwrap();
    let task = service.spawn_purge().unwrap();
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert!(!task.is_finished(), "elle tourne tant que le service vit");
    drop(service);
    tokio::time::timeout(Duration::from_secs(5), task)
        .await
        .unwrap()
        .unwrap();
}
