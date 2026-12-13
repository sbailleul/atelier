//! Causes d'une lecture impossible (ADR 0004), du faux GitHub au graphe et à la réponse HTTP.

use axum::body::to_bytes;
use axum::http::header;
use serde_json::{Value, json};
use tower::ServiceExt;

use super::*;
use crate::graph::{FailureReason, Graph, IssueCode, Node, TruncationCause};

/// Étape d'une lecture, pour le dépôt analysé (`o/r`) comme pour une référence (`o/dep`).
#[derive(Clone, Copy, Debug, PartialEq)]
enum At {
    Repository,
    Ref,
    /// Liste des workflows pour le dépôt analysé, fichier pour une référence.
    Content,
}

type Failure = fn() -> Answer;

fn missing() -> Answer {
    answer(404, r#"{"message":"Not Found"}"#)
}

fn conflict() -> Answer {
    answer(409, r#"{"message":"Git Repository is empty."}"#)
}

fn unprocessable() -> Answer {
    answer(422, r#"{"message":"No commit found"}"#)
}

fn forbidden() -> Answer {
    answer(
        403,
        r#"{"message":"Resource not accessible by personal access token"}"#,
    )
    .header("x-ratelimit-remaining", "4999")
    .header("x-ratelimit-reset", "2000000000")
}

fn bad_credentials() -> Answer {
    answer(401, r#"{"message":"Bad credentials"}"#)
}

fn server_error() -> Answer {
    answer(500, "{}")
}

fn primary_limit() -> Answer {
    answer(403, "{}").header("x-ratelimit-remaining", "0")
}

fn secondary_limit_message() -> Answer {
    answer(
        403,
        r#"{"message":"You have exceeded a secondary rate limit."}"#,
    )
    .header("x-ratelimit-remaining", "4999")
}

fn secondary_limit_retry_after() -> Answer {
    answer(403, "{}").header("retry-after", "90")
}

fn too_many_requests() -> Answer {
    answer(429, "")
}

const QUOTAS: [Failure; 4] = [
    primary_limit,
    secondary_limit_message,
    secondary_limit_retry_after,
    too_many_requests,
];

const NODE_ACTION: &str = "name: Read\nruns:\n  using: node24\n";

/// `o/r` et son workflow `ci.yml`, qui utilise `uses` puis `o/zz@v1` (toujours lisible).
/// `other` répond pour tout le reste.
fn root_with(
    uses: &'static str,
    other: impl Fn(&str) -> Answer + Send + Sync + 'static,
) -> impl Fn(&str) -> Answer + Send + Sync + 'static {
    move |target| match target {
        "/repos/o/r" => repository("o/r", false, "public"),
        "/repos/o/r/commits/refs/heads/main" => ok(SHA),
        t if t.starts_with("/repos/o/r/contents/.github/workflows?") => {
            ok(r#"[{"name":"ci.yml","type":"file"}]"#)
        }
        t if t.starts_with("/repos/o/r/contents/.github/workflows/ci.yml?") => ok(format!(
            "jobs:\n  a:\n    steps:\n      - uses: {uses}\n      - uses: o/zz@v1\n"
        )),
        "/repos/o/zz" => repository("o/zz", false, "public"),
        t if t.starts_with("/repos/o/zz/commits/") => ok(SHA),
        t if t.starts_with("/repos/o/zz/contents/") => ok(NODE_ACTION),
        t => other(t),
    }
}

/// `o/dep`, public et lisible, sauf à l'étape `at`.
fn dep_failing(at: At, failure: Failure) -> impl Fn(&str) -> Answer + Send + Sync + 'static {
    move |target| {
        let step = if target == "/repos/o/dep" {
            At::Repository
        } else if target.contains("/commits/") {
            At::Ref
        } else {
            At::Content
        };
        match step {
            s if s == at => failure(),
            At::Repository => repository("o/dep", false, "public"),
            At::Ref => ok(SHA),
            At::Content => ok(NODE_ACTION),
        }
    }
}

/// Dépôt analysé `o/r`, sain sauf à l'étape `at`.
fn root_failing(at: At, failure: Failure) -> impl Fn(&str) -> Answer + Send + Sync + 'static {
    let healthy = root_with("o/zz@v1", |_| missing());
    move |target| {
        let step = match target {
            "/repos/o/r" => Some(At::Repository),
            "/repos/o/r/commits/refs/heads/main" => Some(At::Ref),
            t if t.starts_with("/repos/o/r/contents/.github/workflows?") => Some(At::Content),
            _ => None,
        };
        if step == Some(at) {
            failure()
        } else {
            healthy(target)
        }
    }
}

async fn run(client: &GithubClient) -> Result<Graph, AnalysisError> {
    let mut source = GithubSource::new(client.for_analysis(None), repo());
    analyze(&mut source, &Limits::default(), OffsetDateTime::UNIX_EPOCH).await
}

fn of<'a>(graph: &'a Graph, namespace: &str) -> &'a Node {
    graph
        .nodes
        .iter()
        .find(|n| !n.entrypoint && n.namespace.as_deref() == Some(namespace))
        .unwrap()
}

fn requests_to(server: &Server, prefix: &str) -> Vec<String> {
    server
        .targets()
        .into_iter()
        .filter(|t| t.starts_with(prefix))
        .collect()
}

/// Réponse de `POST /api/analyses` pour `o/r` : statut, en-têtes, corps.
async fn post(client: &GithubClient) -> (u16, HeaderMap, Value) {
    let app = crate::app(client.clone(), crate::Config::default()).unwrap();
    let request = Request::post("/api/analyses")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(r#"{"repositoryUrl":"https://github.com/o/r"}"#))
        .unwrap();
    let (parts, body) = app.oneshot(request).await.unwrap().into_parts();
    let bytes = to_bytes(body, usize::MAX).await.unwrap();
    (
        parts.status.as_u16(),
        parts.headers,
        serde_json::from_slice(&bytes).unwrap(),
    )
}

#[tokio::test]
async fn each_failing_step_of_a_reference_gives_its_own_cause_without_extra_requests() {
    use FailureReason::{AccessDenied, FileNotFound, RefNotFound, RepositoryNotFound, Unreadable};
    // (étape, réponse, cause, code, requêtes sur `o/dep`, redemandées à l'analyse suivante)
    type Case = (At, Failure, FailureReason, IssueCode, usize, usize);
    let cases: [Case; 12] = [
        (
            At::Repository,
            missing,
            RepositoryNotFound,
            IssueCode::RepositoryNotFound,
            1,
            1,
        ),
        (At::Ref, missing, RefNotFound, IssueCode::RefNotFound, 3, 0),
        (At::Ref, conflict, RefNotFound, IssueCode::RefNotFound, 3, 0),
        (
            At::Ref,
            unprocessable,
            RefNotFound,
            IssueCode::RefNotFound,
            3,
            0,
        ),
        (
            At::Content,
            missing,
            FileNotFound,
            IssueCode::FileNotFound,
            4,
            0,
        ),
        (
            At::Repository,
            forbidden,
            AccessDenied,
            IssueCode::AccessDenied,
            1,
            1,
        ),
        // Visibilité et résolution réussie restent en cache : seul le refus est redemandé.
        (
            At::Ref,
            forbidden,
            AccessDenied,
            IssueCode::AccessDenied,
            2,
            1,
        ),
        (
            At::Content,
            forbidden,
            AccessDenied,
            IssueCode::AccessDenied,
            3,
            1,
        ),
        (
            At::Repository,
            server_error,
            Unreadable,
            IssueCode::Unreadable,
            1,
            1,
        ),
        (
            At::Ref,
            server_error,
            Unreadable,
            IssueCode::Unreadable,
            2,
            1,
        ),
        (
            At::Content,
            server_error,
            Unreadable,
            IssueCode::Unreadable,
            3,
            1,
        ),
        (
            At::Content,
            unprocessable,
            Unreadable,
            IssueCode::Unreadable,
            3,
            1,
        ),
    ];
    for (at, failure, reason, code, first, again) in cases {
        let server = Server::start(root_with("o/dep@v1", dep_failing(at, failure))).await;
        let client = server.client();
        let graph = run(&client).await.unwrap();
        let context = format!("{at:?} {}", failure().status);

        let node = of(&graph, "o/dep");
        assert_eq!(node.status, Status::Failed(reason), "{context}");
        let resolved = node.version.as_ref().and_then(|v| v.resolved.as_deref());
        assert_eq!(resolved.is_some(), at == At::Content, "{context}");
        assert_eq!(graph.issues.len(), 1, "{context}");
        assert_eq!(graph.issues[0].code, code, "{context}");
        assert_eq!(graph.issues[0].node_id.as_ref(), Some(&node.id));
        assert!(!graph.truncated, "{context} : pas une borne");
        // la lecture suivante a lieu : rien n'est bloqué
        assert_eq!(of(&graph, "o/zz").status, Status::Analyzed, "{context}");
        assert_eq!(
            requests_to(&server, "/repos/o/dep").len(),
            first,
            "{context}"
        );

        run(&client).await.unwrap();
        assert_eq!(
            requests_to(&server, "/repos/o/dep").len(),
            first + again,
            "{context} : analyse suivante"
        );
    }
}

#[tokio::test]
async fn causes_are_serialized_with_the_contract_names() {
    for (at, failure, reason) in [
        (At::Repository, missing as Failure, "repository_not_found"),
        (At::Ref, missing, "ref_not_found"),
        (At::Content, missing, "file_not_found"),
        (At::Content, forbidden, "access_denied"),
    ] {
        let server = Server::start(root_with("o/dep@v1", dep_failing(at, failure))).await;
        let graph = serde_json::to_value(run(&server.client()).await.unwrap()).unwrap();
        assert_eq!(graph["nodes"][1]["status"], "failed");
        assert_eq!(graph["nodes"][1]["reason"], reason);
        assert_eq!(graph["issues"][0]["code"], reason);
        assert_eq!(graph["truncationCauses"], json!([]));
    }
}

#[tokio::test]
async fn a_reusable_workflow_and_a_long_form_ref_cost_what_the_adr_says() {
    let healthy = root_with("o/zz@v1", dep_failing(At::Content, missing));
    let server = Server::start(move |target| {
        if target.starts_with("/repos/o/r/contents/.github/workflows/ci.yml?") {
            ok("jobs:\n  a:\n    uses: o/dep/.github/workflows/w.yml@v1\n")
        } else {
            healthy(target)
        }
    })
    .await;
    let graph = run(&server.client()).await.unwrap();
    assert_eq!(
        of(&graph, "o/dep").status,
        Status::Failed(FailureReason::FileNotFound)
    );
    assert_eq!(requests_to(&server, "/repos/o/dep").len(), 3);

    for uses in [
        "o/dep@refs/tags/v9",
        "o/dep@fedcba9876543210fedcba9876543210fedcba98",
    ] {
        let server = Server::start(root_with(uses, dep_failing(At::Ref, unprocessable))).await;
        let graph = run(&server.client()).await.unwrap();
        assert_eq!(
            of(&graph, "o/dep").status,
            Status::Failed(FailureReason::RefNotFound),
            "{uses}"
        );
        assert_eq!(requests_to(&server, "/repos/o/dep").len(), 2, "{uses}");
    }
}

#[tokio::test]
async fn an_oversized_repository_answer_is_unreadable_not_a_large_file() {
    let server = Server::start(root_with(
        "o/dep@v1",
        dep_failing(At::Repository, || ok(vec![b' '; MAX_REPOSITORY_BYTES + 1])),
    ))
    .await;
    let graph = run(&server.client()).await.unwrap();
    assert_eq!(
        of(&graph, "o/dep").status,
        Status::Failed(FailureReason::Unreadable)
    );
}

#[tokio::test]
async fn private_internal_and_absent_repositories_get_the_same_answer() {
    let hidden: [Failure; 4] = [
        missing,
        || repository("o/Canonical-Name", true, "private"),
        || repository("o/Canonical-Name", false, "internal"),
        // La visibilité est examinée avant le nom et la branche.
        || {
            ok(
                r#"{"id":1,"full_name":"o/../x","private":true,"visibility":"private","default_branch":""}"#,
            )
        },
    ];

    // Dépôt analysé.
    let mut answers = Vec::new();
    for failure in hidden {
        let server = Server::start(root_failing(At::Repository, failure)).await;
        let client = server.client();
        let (status, headers, body) = post(&client).await;
        assert_eq!(server.targets(), ["/repos/o/r"]);
        // rien en cache : la même question est reposée
        post(&client).await;
        assert_eq!(server.count(), 2);
        answers.push((status, headers, body));
    }
    assert_eq!(answers[0].0, 404);
    assert_eq!(answers[0].2["code"], "repository_not_found");
    for other in &answers[1..] {
        assert_eq!(*other, answers[0]);
    }

    // Référence.
    let mut answers = Vec::new();
    for failure in hidden {
        let server =
            Server::start(root_with("o/dep@v1", dep_failing(At::Repository, failure))).await;
        let client = server.client();
        let (status, headers, mut body) = post(&client).await;
        assert_eq!(status, 200);
        body.as_object_mut().unwrap().remove("generatedAt");
        let node = &body["nodes"][1];
        assert_eq!(node["reason"], "repository_not_found");
        assert!(node["version"].get("resolved").is_none());
        assert!(!body.to_string().contains("Canonical-Name"));
        assert_eq!(requests_to(&server, "/repos/o/dep"), ["/repos/o/dep"]);
        run(&client).await.unwrap();
        assert_eq!(requests_to(&server, "/repos/o/dep").len(), 2);
        let mut headers = headers;
        // la longueur dépend de `generatedAt`
        headers.remove(header::CONTENT_LENGTH);
        answers.push((headers, body, server.targets()));
    }
    for other in &answers[1..] {
        assert_eq!(*other, answers[0]);
    }
}

#[tokio::test]
async fn each_failure_while_opening_the_analyzed_repository_has_its_error() {
    use AnalysisError::{AccessDenied, NoWorkflows, Provider, RepositoryNotFound};
    let cases: [(At, Failure, AnalysisError, u16, &str); 12] = [
        (
            At::Repository,
            missing,
            RepositoryNotFound,
            404,
            "repository_not_found",
        ),
        (At::Ref, missing, NoWorkflows, 422, "no_workflows"),
        (At::Ref, conflict, NoWorkflows, 422, "no_workflows"),
        (At::Ref, unprocessable, NoWorkflows, 422, "no_workflows"),
        (At::Content, missing, NoWorkflows, 422, "no_workflows"),
        (
            At::Repository,
            forbidden,
            AccessDenied,
            502,
            "provider_access_denied",
        ),
        (
            At::Ref,
            forbidden,
            AccessDenied,
            502,
            "provider_access_denied",
        ),
        (
            At::Content,
            forbidden,
            AccessDenied,
            502,
            "provider_access_denied",
        ),
        (
            At::Repository,
            bad_credentials,
            Provider,
            502,
            "provider_error",
        ),
        (At::Ref, bad_credentials, Provider, 502, "provider_error"),
        (
            At::Content,
            bad_credentials,
            Provider,
            502,
            "provider_error",
        ),
        (At::Content, server_error, Provider, 502, "provider_error"),
    ];
    for (at, failure, error, status, code) in cases {
        let context = format!("{at:?} {}", failure().status);
        let server = Server::start(root_failing(at, failure)).await;
        assert_eq!(run(&server.client()).await, Err(error), "{context}");

        let server = Server::start(root_failing(at, failure)).await;
        let (got, headers, body) = post(&server.client()).await;
        assert_eq!(
            (got, body["code"].as_str().unwrap()),
            (status, code),
            "{context}"
        );
        assert!(!headers.contains_key(header::RETRY_AFTER), "{context}");
    }
}

#[tokio::test]
async fn rate_limits_are_never_reported_as_a_refusal() {
    for failure in QUOTAS {
        for at in [At::Repository, At::Ref, At::Content] {
            let context = format!("{at:?} {}", String::from_utf8_lossy(&failure().body));

            // dépôt analysé
            let server = Server::start(root_failing(at, failure)).await;
            let (status, headers, body) = post(&server.client()).await;
            assert_eq!(status, 503, "{context}");
            assert_eq!(body["code"], "provider_quota_exhausted", "{context}");
            assert!(headers.contains_key(header::RETRY_AFTER), "{context}");

            // référence, après le workflow racine
            let server = Server::start(root_with("o/dep@v1", dep_failing(at, failure))).await;
            let graph = run(&server.client()).await.unwrap();
            let skipped = Status::NotAnalyzed(SkipReason::QuotaExhausted);
            assert_eq!(of(&graph, "o/dep").status, skipped, "{context}");
            assert_eq!(of(&graph, "o/zz").status, skipped, "{context}");
            assert_eq!(graph.truncation_causes, [TruncationCause::QuotaExhausted]);
            assert!(graph.quota_reset_at.is_some());
            assert!(requests_to(&server, "/repos/o/zz").is_empty(), "{context}");
        }
    }
}

#[tokio::test]
async fn a_listed_root_workflow_that_cannot_be_read_is_a_node_like_the_others() {
    for (failure, reason) in [
        (missing as Failure, FailureReason::FileNotFound),
        (forbidden, FailureReason::AccessDenied),
    ] {
        let healthy = root_with("o/zz@v1", |_| missing());
        let server = Server::start(move |target| {
            if target.starts_with("/repos/o/r/contents/.github/workflows/ci.yml?") {
                failure()
            } else {
                healthy(target)
            }
        })
        .await;
        let graph = run(&server.client()).await.unwrap();
        assert!(graph.nodes[0].entrypoint);
        assert_eq!(graph.nodes[0].status, Status::Failed(reason));
    }

    let healthy = root_with("o/zz@v1", |_| missing());
    let server = Server::start(move |target| {
        if target.starts_with("/repos/o/r/contents/.github/workflows/ci.yml?") {
            bad_credentials()
        } else {
            healthy(target)
        }
    })
    .await;
    assert_eq!(run(&server.client()).await, Err(AnalysisError::Provider));
}

#[tokio::test]
async fn a_refused_token_aborts_the_analysis_even_after_files_were_read() {
    for at in [At::Repository, At::Ref, At::Content] {
        let server = Server::start(root_with("o/dep@v1", dep_failing(at, bad_credentials))).await;
        let client = GithubClient::for_tests(&server.url, Some(FAKE_TOKEN));
        let (status, headers, body) = post(&client).await;
        assert_eq!(status, 502, "{at:?}");
        assert_eq!(body["code"], "provider_error", "{at:?}");
        assert!(body.get("nodes").is_none(), "aucun graphe partiel");
        assert!(!headers.contains_key(header::RETRY_AFTER));
        assert!(!format!("{headers:?}{body}").contains(FAKE_TOKEN));
        assert!(requests_to(&server, "/repos/o/zz").is_empty(), "{at:?}");
    }
}

#[tokio::test]
async fn after_a_refused_token_no_call_is_made_for_a_while_and_it_is_never_a_quota() {
    let healthy = root_with("o/zz@v1", |_| missing());
    let server = Server::start(move |target| {
        if target.ends_with("/refused?ref=0123456789abcdef0123456789abcdef01234567") {
            bad_credentials()
        } else {
            healthy(target)
        }
    })
    .await;
    let client = GithubClient::for_tests_with_pause(&server.url, Duration::from_millis(500));
    // met le dépôt, la ref et les fichiers en cache
    run(&client).await.unwrap();
    let api = client.for_analysis(None);
    assert_eq!(
        api.read_file(&repo(), SHA, "refused", 10).await,
        Err(ApiError::Unauthorized)
    );
    let calls = server.count();

    let other = client.for_analysis(None);
    assert_eq!(
        other.read_file(&repo(), SHA, "never-read", 10).await,
        Err(ApiError::Unauthorized)
    );
    // ce qui est en cache reste lisible
    other.repository(&repo()).await.result.unwrap();
    other
        .read_file(&repo(), SHA, ".github/workflows/ci.yml", 1000)
        .await
        .unwrap();
    // la liste des workflows demande un appel : erreur du fournisseur, pas un quota
    let (status, headers, body) = post(&client).await;
    assert_eq!((status, &body["code"]), (502, &json!("provider_error")));
    assert!(!headers.contains_key(header::RETRY_AFTER));
    assert_eq!(server.count(), calls);

    tokio::time::sleep(Duration::from_millis(700)).await;
    run(&client).await.unwrap();
    assert!(server.count() > calls, "les appels reprennent");
}

#[tokio::test]
async fn the_pause_lasts_sixty_seconds_and_is_checked_before_the_quota() {
    let client = GithubClient::new(None).unwrap();
    assert_eq!(client.inner.unauthorized_pause, Duration::from_secs(60));

    let server = Server::start(|_| ok("x")).await;
    let api = server.api();
    api.block_until(OffsetDateTime::now_utc() + time::Duration::minutes(10));
    api.pause_after_unauthorized(Instant::now());
    assert_eq!(
        api.read_file(&repo(), SHA, "a", 10).await,
        Err(ApiError::Unauthorized)
    );
    assert_eq!(server.count(), 0);
}

#[tokio::test]
async fn a_forbidden_answer_whose_body_cannot_be_read_is_not_assumed_to_be_a_refusal() {
    let server = Server::start(|_| Answer {
        stall: true,
        ..answer(403, vec![b'a'; 100])
    })
    .await;
    let api = server
        .client()
        .for_analysis(Some(Instant::now() + Duration::from_millis(300)));
    assert_eq!(
        api.read_file(&repo(), SHA, "a", 10).await,
        Err(ApiError::DeadlineExceeded)
    );

    let oversized = Server::start(|_| answer(403, vec![b'a'; MAX_ERROR_BYTES + 1])).await;
    assert_eq!(
        oversized.api().read_file(&repo(), SHA, "a", 10).await,
        Err(ApiError::AccessDenied)
    );
}
