//! Client HTTP contre un faux GitHub local. Aucun test ne joint le vrai GitHub.

mod causes;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::Body;
use axum::http::{HeaderMap, Request, Response, StatusCode};
use time::OffsetDateTime;

use super::*;
use crate::github::GithubSource;
use crate::graph::{AnalysisError, Limits, SkipReason, Status, analyze};

const SHA: &str = "0123456789abcdef0123456789abcdef01234567";
/// Valeur factice, sans le format d'un jeton réel.
const FAKE_TOKEN: &str = "test-token-not-a-secret";

struct Seen {
    target: String,
    headers: HeaderMap,
}

struct Answer {
    status: u16,
    headers: Vec<(&'static str, String)>,
    body: Vec<u8>,
    delay: Duration,
    /// Corps envoyé par morceaux, sans `Content-Length`.
    chunked: bool,
    /// Les en-têtes et le début du corps partent, la suite n'arrive jamais.
    stall: bool,
}

fn answer(status: u16, body: impl Into<Vec<u8>>) -> Answer {
    Answer {
        status,
        headers: Vec::new(),
        body: body.into(),
        delay: Duration::ZERO,
        chunked: false,
        stall: false,
    }
}

fn ok(body: impl Into<Vec<u8>>) -> Answer {
    answer(200, body)
}

impl Answer {
    fn header(mut self, name: &'static str, value: impl Into<String>) -> Self {
        self.headers.push((name, value.into()));
        self
    }
}

fn redirect_to(location: impl Into<String>) -> Answer {
    answer(301, "").header("location", location)
}

fn repository(full_name: &str, private: bool, visibility: &str) -> Answer {
    ok(format!(
        r#"{{"id":1,"full_name":"{full_name}","private":{private},"visibility":"{visibility}","default_branch":"main"}}"#
    ))
}

struct Server {
    url: String,
    seen: Arc<Mutex<Vec<Seen>>>,
}

impl Server {
    async fn start(script: impl Fn(&str) -> Answer + Send + Sync + 'static) -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let seen: Arc<Mutex<Vec<Seen>>> = Arc::default();
        let log = Arc::clone(&seen);
        let script = Arc::new(script);
        let app = Router::new().fallback(move |request: Request<Body>| {
            let log = Arc::clone(&log);
            let script = Arc::clone(&script);
            async move {
                let target = request.uri().to_string();
                log.lock().unwrap().push(Seen {
                    target: target.clone(),
                    headers: request.headers().clone(),
                });
                let answer = script(&target);
                tokio::time::sleep(answer.delay).await;
                let mut response =
                    Response::builder().status(StatusCode::from_u16(answer.status).unwrap());
                for (name, value) in answer.headers {
                    response = response.header(name, value);
                }
                let body = if answer.chunked || answer.stall {
                    Body::new(Chunks {
                        parts: answer.body.chunks(1024).map(<[u8]>::to_vec).collect(),
                        stall: answer.stall,
                    })
                } else {
                    Body::from(answer.body)
                };
                response.body(body).unwrap()
            }
        });
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        Self { url, seen }
    }

    fn count(&self) -> usize {
        self.seen.lock().unwrap().len()
    }

    fn targets(&self) -> Vec<String> {
        self.seen
            .lock()
            .unwrap()
            .iter()
            .map(|s| s.target.clone())
            .collect()
    }

    fn client(&self) -> GithubClient {
        GithubClient::for_tests(&self.url, None)
    }

    fn api(&self) -> GithubApi {
        self.client().for_analysis(None)
    }
}

/// Corps sans taille annoncée.
struct Chunks {
    parts: std::collections::VecDeque<Vec<u8>>,
    stall: bool,
}

impl axum::body::HttpBody for Chunks {
    type Data = axum::body::Bytes;
    type Error = std::convert::Infallible;

    fn poll_frame(
        mut self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Option<Result<http_body::Frame<Self::Data>, Self::Error>>> {
        match self.parts.pop_front() {
            Some(part) => std::task::Poll::Ready(Some(Ok(http_body::Frame::data(part.into())))),
            // Jamais réveillé : le client doit abandonner de lui-même.
            None if self.stall => std::task::Poll::Pending,
            None => std::task::Poll::Ready(None),
        }
    }
}

fn repo() -> RepoName {
    RepoName::new("o", "r").unwrap()
}

#[tokio::test]
async fn sends_the_expected_headers_and_never_the_token_without_one() {
    let server = Server::start(|target| match target {
        "/repos/o/r" => repository("o/r", false, "public"),
        t if t.contains("/commits/") => ok(SHA),
        t if t.starts_with("/repos/o/r/contents/.github/workflows?") => ok("[]"),
        _ => ok("x"),
    })
    .await;

    let client = GithubClient::for_tests(&server.url, Some(FAKE_TOKEN));
    assert!(client.is_authenticated());
    let api = client.for_analysis(None);
    api.repository(&repo()).await.result.unwrap();
    api.resolve_ref(&repo(), "refs/heads/main").await.unwrap();
    api.list_workflows(&repo(), SHA).await.unwrap();
    api.read_file(&repo(), SHA, "action.yml", 100)
        .await
        .unwrap();

    {
        let seen = server.seen.lock().unwrap();
        let accepts: Vec<_> = seen
            .iter()
            .map(|s| s.headers["accept"].to_str().unwrap())
            .collect();
        assert_eq!(accepts, [ACCEPT_JSON, ACCEPT_SHA, ACCEPT_JSON, ACCEPT_RAW]);
        for request in seen.iter() {
            assert_eq!(request.headers["x-github-api-version"], "2026-03-10");
            assert_eq!(request.headers["user-agent"], "chara");
            assert_eq!(
                request.headers["authorization"],
                format!("Bearer {FAKE_TOKEN}")
            );
        }
    }

    let anonymous = Server::start(|_| repository("o/r", false, "public")).await;
    assert!(!anonymous.client().is_authenticated());
    anonymous.api().repository(&repo()).await.result.unwrap();
    assert!(
        !anonymous.seen.lock().unwrap()[0]
            .headers
            .contains_key("authorization")
    );
}

#[test]
fn token_errors_never_carry_the_value_and_production_is_https_to_github() {
    let error = GithubClient::new(Some("bad\nvalue-xyz")).err().unwrap();
    assert!(!format!("{error} {error:?}").contains("value-xyz"));
    let client = GithubClient::new(Some(FAKE_TOKEN)).unwrap();
    assert_eq!(client.inner.base.as_str(), "https://api.github.com/");
    let header = client.inner.authorization.as_ref().unwrap();
    assert!(header.is_sensitive());
    assert!(!format!("{header:?}").contains(FAKE_TOKEN));
}

#[tokio::test]
async fn only_public_repositories_are_readable() {
    for (private, visibility) in [
        (true, "private"),
        (true, "public"),
        (false, "internal"),
        (false, "private"),
    ] {
        let server = Server::start(move |_| repository("o/r", private, visibility)).await;
        assert_eq!(
            server.api().repository(&repo()).await.result,
            Err(ApiError::NotFound),
            "{private} {visibility}"
        );
    }
    let without = Server::start(|_| {
        ok(r#"{"id":1,"full_name":"o/r","private":false,"default_branch":"main"}"#)
    })
    .await;
    assert_eq!(
        without.api().repository(&repo()).await.result,
        Err(ApiError::NotFound)
    );
    let absent = Server::start(|_| answer(404, "{}")).await;
    assert_eq!(
        absent.api().repository(&repo()).await.result,
        Err(ApiError::NotFound)
    );
}

#[tokio::test]
async fn repository_answers_are_validated() {
    for body in [
        r#"{"id":1,"full_name":"o/../x","private":false,"visibility":"public","default_branch":"main"}"#,
        r#"{"id":1,"full_name":"o/r","private":false,"visibility":"public","default_branch":"a/../b"}"#,
        r#"{"id":1,"full_name":"o/r","private":false,"visibility":"public","default_branch":"a\nb"}"#,
        r#"{"id":1,"full_name":"o/r","private":false,"visibility":"public","default_branch":""}"#,
        r#"{"full_name":"o/r","private":false,"visibility":"public","default_branch":"main"}"#,
        r#"{"id":-1,"full_name":"o/r","private":false,"visibility":"public","default_branch":"main"}"#,
        "not json",
    ] {
        let server = Server::start(move |_| ok(body)).await;
        assert_eq!(
            server.api().repository(&repo()).await.result,
            Err(ApiError::Unreadable),
            "{body}"
        );
    }
}

#[tokio::test]
async fn renamed_repository_redirect_is_followed_on_the_same_origin_only() {
    let server = Server::start(|target| match target {
        "/repos/o/r" => redirect_to("/repositories/1"),
        "/repositories/1" => repository("New/Name", false, "public"),
        _ => answer(404, ""),
    })
    .await;
    let reply = server.api().repository(&repo()).await;
    assert_eq!(reply.redirects, 1);
    let info = reply.result.unwrap();
    assert_eq!(info.name.full(), "New/Name");
    assert_eq!(server.targets(), ["/repos/o/r", "/repositories/1"]);

    let private = Server::start(|target| match target {
        "/repos/o/r" => redirect_to("/repositories/1"),
        _ => repository("o/secret", true, "private"),
    })
    .await;
    assert_eq!(
        private.api().repository(&repo()).await.result,
        Err(ApiError::NotFound)
    );
}

#[tokio::test]
async fn redirects_elsewhere_or_in_a_loop_are_refused() {
    let elsewhere = Server::start(|_| repository("o/r", false, "public")).await;
    let other = elsewhere.url.clone();
    let host_with_credentials = |url: &str| url.replace("http://", "http://user:pw@");
    for location in [
        format!("{other}/repos/o/r"),
        "https://api.github.com/repos/o/r".to_owned(),
        "//evil.invalid/repos/o/r".to_owned(),
    ] {
        let to = location.clone();
        let server = Server::start(move |_| redirect_to(to.clone())).await;
        let api = GithubClient::for_tests(&server.url, Some(FAKE_TOKEN)).for_analysis(None);
        assert_eq!(
            api.repository(&repo()).await.result,
            Err(ApiError::Unreadable),
            "{location}"
        );
        assert_eq!(server.count(), 1);
    }
    assert_eq!(
        elsewhere.count(),
        0,
        "le jeton ne part pas vers un autre hôte"
    );

    let server = Server::start(|_| redirect_to("/repos/o/r")).await;
    assert_eq!(
        server.api().repository(&repo()).await.result,
        Err(ApiError::Unreadable)
    );
    assert_eq!(server.count(), 4, "la requête puis trois redirections");

    let own = Arc::new(Mutex::new(String::new()));
    let own_url = Arc::clone(&own);
    let server =
        Server::start(move |_| redirect_to(format!("{}/x", own_url.lock().unwrap()))).await;
    *own.lock().unwrap() = host_with_credentials(&server.url);
    assert_eq!(
        server.api().repository(&repo()).await.result,
        Err(ApiError::Unreadable)
    );
    assert_eq!(server.count(), 1);
}

#[tokio::test]
async fn other_endpoints_do_not_follow_redirects() {
    let server = Server::start(|_| redirect_to("/repositories/1/contents/x")).await;
    let api = server.api();
    assert_eq!(
        api.resolve_ref(&repo(), "refs/tags/v1").await,
        Err(ApiError::Unreadable)
    );
    assert_eq!(
        api.list_workflows(&repo(), SHA).await,
        Err(ApiError::Unreadable)
    );
    assert_eq!(
        api.read_file(&repo(), SHA, "x", 10).await,
        Err(ApiError::Unreadable)
    );
    assert_eq!(server.count(), 3);
}

#[tokio::test]
async fn refs_and_paths_are_encoded_segment_by_segment() {
    let server = Server::start(|target| {
        if target.contains("/commits/") {
            ok(SHA)
        } else {
            ok("x")
        }
    })
    .await;
    let api = server.api();
    api.resolve_ref(&repo(), "refs/tags/release/v1+2")
        .await
        .unwrap();
    api.resolve_ref(&repo(), "refs/heads/a?b#c&d%2e")
        .await
        .unwrap();
    api.read_file(&repo(), SHA, ".github/workflows/my ci é?ref=x#.yml", 10)
        .await
        .unwrap();
    api.read_file(&repo(), SHA, ".github/workflows/%2e%2e", 10)
        .await
        .unwrap();
    assert_eq!(
        server.targets(),
        [
            "/repos/o/r/commits/refs/tags/release/v1%2B2".to_owned(),
            "/repos/o/r/commits/refs/heads/a%3Fb%23c%26d%252e".to_owned(),
            format!(
                "/repos/o/r/contents/.github/workflows/my%20ci%20%C3%A9%3Fref%3Dx%23.yml?ref={SHA}"
            ),
            format!("/repos/o/r/contents/.github/workflows/%252e%252e?ref={SHA}"),
        ]
    );

    for bad in ["refs/tags/../x", "refs/tags//x", ".."] {
        assert_eq!(
            api.resolve_ref(&repo(), bad).await,
            Err(ApiError::NotFound),
            "{bad}"
        );
        assert_eq!(
            api.read_file(&repo(), SHA, bad, 10).await,
            Err(ApiError::NotFound),
            "{bad}"
        );
    }
    assert_eq!(
        api.read_file(&repo(), "main", "x", 10).await,
        Err(ApiError::Unreadable)
    );
    assert_eq!(
        server.count(),
        4,
        "rien n'est envoyé pour une entrée refusée"
    );
}

#[tokio::test]
async fn commit_ids_must_be_forty_hex_digits() {
    for body in [
        "abc",
        &SHA[1..],
        "g123456789abcdef0123456789abcdef01234567",
        r#"{"sha":"x"}"#,
    ] {
        let owned = body.to_owned();
        let server = Server::start(move |_| ok(owned.clone())).await;
        assert_eq!(
            server.api().resolve_ref(&repo(), "refs/tags/v1").await,
            Err(ApiError::Unreadable),
            "{body}"
        );
    }
    let long = Server::start(|_| ok("a".repeat(1000))).await;
    assert_eq!(
        long.api().resolve_ref(&repo(), "refs/tags/v1").await,
        Err(ApiError::Unreadable)
    );
    for status in [404, 409, 422] {
        let server = Server::start(move |_| answer(status, "{}")).await;
        assert_eq!(
            server.api().resolve_ref(&repo(), "refs/tags/v1").await,
            Err(ApiError::NotFound)
        );
    }
    for (status, expected) in [
        (401, ApiError::Unauthorized),
        (403, ApiError::AccessDenied),
        (500, ApiError::Unreadable),
        (451, ApiError::Unreadable),
    ] {
        let server = Server::start(move |_| answer(status, "{}")).await;
        assert_eq!(
            server.api().resolve_ref(&repo(), "refs/tags/v1").await,
            Err(expected),
            "{status}"
        );
    }
}

#[tokio::test]
async fn bodies_are_bounded_with_or_without_content_length() {
    for chunked in [false, true] {
        let server = Server::start(move |_| Answer {
            chunked,
            ..ok(vec![b'a'; 5000])
        })
        .await;
        let api = server.api();
        assert_eq!(
            api.read_file(&repo(), SHA, "x", 4999).await,
            Err(ApiError::TooLarge),
            "{chunked}"
        );
        assert_eq!(
            api.read_file(&repo(), SHA, "x", 5000)
                .await
                .map(|b| b.len()),
            Ok(5000)
        );
    }
    let listing = Server::start(|_| ok(vec![b' '; MAX_LISTING_BYTES + 1])).await;
    assert_eq!(
        listing.api().list_workflows(&repo(), SHA).await,
        Err(ApiError::TooLarge)
    );
}

#[tokio::test]
async fn listing_keeps_files_and_symlinks_with_their_raw_names() {
    let server = Server::start(|_| {
        ok(
            r#"[{"name":"ci.yml","type":"file"},{"name":"my ci é.yml","type":"file"},
              {"name":"link.yml","type":"symlink"},{"name":"d.yml","type":"dir"},
              {"name":"s","type":"submodule"}]"#,
        )
    })
    .await;
    assert_eq!(
        server.api().list_workflows(&repo(), SHA).await.unwrap(),
        ["ci.yml", "my ci é.yml", "link.yml"]
    );
    let file = Server::start(|_| ok(r#"{"name":"workflows","type":"file"}"#)).await;
    assert_eq!(
        file.api().list_workflows(&repo(), SHA).await,
        Err(ApiError::NotFound)
    );
}

#[tokio::test]
async fn cache_is_shared_between_analyses() {
    let server = Server::start(|target| match target {
        "/repos/o/r" => redirect_to("/repositories/1"),
        "/repositories/1" => repository("o/r", false, "public"),
        t if t.contains("/commits/") => ok(SHA),
        t if t.contains("missing") => answer(404, ""),
        _ => ok("content"),
    })
    .await;
    let client = server.client();
    for round in 0..2 {
        let api = client.for_analysis(None);
        let reply = api.repository(&repo()).await;
        reply.result.unwrap();
        assert_eq!(reply.redirects, if round == 0 { 1 } else { 0 });
        api.resolve_ref(&repo(), "refs/tags/v1").await.unwrap();
        assert_eq!(
            api.read_file(&repo(), SHA, "a", 100).await.unwrap(),
            b"content"
        );
        assert_eq!(
            api.read_file(&repo(), SHA, "missing", 100).await,
            Err(ApiError::NotFound)
        );
    }
    assert_eq!(server.count(), 5);
    // la casse de owner/repo est ignorée par GitHub
    let upper = RepoName::new("O", "R").unwrap();
    client
        .for_analysis(None)
        .read_file(&upper, SHA, "a", 100)
        .await
        .unwrap();
    assert_eq!(server.count(), 5);
    // la borne de l'appelant vaut aussi pour le cache
    assert_eq!(
        client
            .for_analysis(None)
            .read_file(&repo(), SHA, "a", 3)
            .await,
        Err(ApiError::TooLarge)
    );
}

#[tokio::test]
async fn exhausted_quota_stops_all_calls_until_the_reset() {
    let reset = OffsetDateTime::now_utc().unix_timestamp() + 600;
    let server = Server::start(move |target| {
        if target.ends_with("/cached") || target.contains("cached?") {
            ok("kept")
        } else {
            answer(403, "{}")
                .header("x-ratelimit-remaining", "0")
                .header("x-ratelimit-reset", reset.to_string())
        }
    })
    .await;
    let client = server.client();
    let api = client.for_analysis(None);
    api.read_file(&repo(), SHA, "cached", 10).await.unwrap();
    let expected = Err(ApiError::QuotaExhausted {
        reset_at: OffsetDateTime::from_unix_timestamp(reset).unwrap(),
    });
    assert_eq!(api.read_file(&repo(), SHA, "a", 10).await, expected);
    assert_eq!(server.count(), 2);
    // plus aucun appel, y compris pour une autre analyse ; le cache répond encore
    let other = client.for_analysis(None);
    assert_eq!(other.read_file(&repo(), SHA, "b", 10).await, expected);
    assert_eq!(
        other.repository(&repo()).await.result.map(|_| ()),
        expected.clone().map(|_: Vec<u8>| ())
    );
    assert_eq!(
        other.read_file(&repo(), SHA, "cached", 10).await.unwrap(),
        b"kept"
    );
    assert_eq!(server.count(), 2);
}

#[tokio::test]
async fn the_visibility_check_neither_reads_nor_fills_the_analysis_cache() {
    // Public à l'analyse, privé ensuite : la vérification doit le voir sans attendre les 5
    // minutes du cache des analyses, et ne doit pas non plus le remplir.
    let private = Arc::new(AtomicBool::new(false));
    let flag = Arc::clone(&private);
    let server = Server::start(move |target| match target {
        "/repos/o/r" if flag.load(Ordering::SeqCst) => repository("o/r", true, "private"),
        "/repos/o/r" => repository("o/r", false, "public"),
        _ => ok("x"),
    })
    .await;
    let client = server.client();
    let analysis = client.for_analysis(None);
    analysis.repository(&repo()).await.result.unwrap();
    assert_eq!(server.count(), 1);
    analysis.repository(&repo()).await.result.unwrap();
    assert_eq!(server.count(), 1, "le cache des analyses répond");

    private.store(true, Ordering::SeqCst);
    let check = client.for_verification(None);
    assert_eq!(
        check.repository(&repo()).await.result.map(|_| ()),
        Err(ApiError::NotFound),
        "un dépôt devenu privé n'est pas caché par le constat des analyses"
    );
    assert_eq!(server.count(), 2);

    // Dans l'autre sens : une vérification ne remplit rien pour les analyses.
    private.store(false, Ordering::SeqCst);
    let fresh = server.client();
    let check = fresh.for_verification(None);
    check.repository(&repo()).await.result.unwrap();
    check.repository(&repo()).await.result.unwrap();
    assert_eq!(server.count(), 4, "chaque vérification interroge GitHub");
    fresh
        .for_analysis(None)
        .repository(&repo())
        .await
        .result
        .unwrap();
    assert_eq!(
        server.count(),
        5,
        "l'analyse n'a rien trouvé dans son cache"
    );
}

#[tokio::test]
async fn private_internal_and_absent_repositories_are_the_same_reply_for_analyses_and_checks() {
    // GitHub répond `404` à un jeton sans accès : inexistant, privé et interne se confondent
    // déjà chez lui. Les dépôts que le jeton verrait quand même (privé, interne, visibilité
    // absente) reçoivent la même réponse, pour une analyse comme pour la vérification d'un lien.
    let hidden: [fn() -> Answer; 5] = [
        || answer(404, r#"{"message":"Not Found"}"#),
        || repository("o/r", true, "private"),
        || repository("o/r", false, "internal"),
        || repository("o/r", true, "internal"),
        || ok(r#"{"id":1,"full_name":"o/r","private":true,"default_branch":"main"}"#),
    ];
    for failure in hidden {
        let server = Server::start(move |_| failure()).await;
        let client = server.client();
        for api in [client.for_analysis(None), client.for_verification(None)] {
            let reply = api.repository(&repo()).await;
            assert_eq!(reply.result.map(|_| ()), Err(ApiError::NotFound));
            assert_eq!(reply.redirects, 0);
        }
        // Rien n'est retenu : chaque question est reposée.
        let again = client.for_analysis(None).repository(&repo()).await;
        assert_eq!(again.result.map(|_| ()), Err(ApiError::NotFound));
        // Trois appels à GitHub : l'analyse, la vérification, puis la question reposée (aucun cache).
        assert_eq!(server.count(), 3);
    }
}

#[test]
fn quota_detection_and_reset_times() {
    let now = OffsetDateTime::from_unix_timestamp(1_000_000).unwrap();
    let after = |s: i64| Some(now + time::Duration::seconds(s));
    let headers = |pairs: &[(&'static str, &'static str)]| {
        let mut map = HeaderMap::new();
        for (name, value) in pairs {
            map.insert(*name, HeaderValue::from_static(value));
        }
        map
    };
    let forbidden = StatusCode::FORBIDDEN;
    let reset = |s, h: &[(&'static str, &'static str)], b: &str| {
        quota_reset(s, &headers(h), b.as_bytes(), now)
    };

    assert_eq!(reset(forbidden, &[("retry-after", "30")], ""), after(30));
    assert_eq!(
        reset(
            forbidden,
            &[
                ("x-ratelimit-remaining", "0"),
                ("x-ratelimit-reset", "1000900")
            ],
            ""
        ),
        after(900)
    );
    assert_eq!(
        reset(forbidden, &[("x-ratelimit-remaining", "0")], ""),
        after(60)
    );
    assert_eq!(
        reset(
            forbidden,
            &[],
            r#"{"message":"You have exceeded a secondary rate limit."}"#
        ),
        after(60)
    );
    assert_eq!(reset(StatusCode::TOO_MANY_REQUESTS, &[], ""), after(60));
    // échéance illisible, passée ou aberrante
    assert_eq!(reset(forbidden, &[("retry-after", "soon")], ""), after(60));
    assert_eq!(reset(forbidden, &[("retry-after", "-5")], ""), after(60));
    assert_eq!(
        reset(forbidden, &[("retry-after", "999999999999999999")], ""),
        after(60)
    );
    assert_eq!(
        reset(forbidden, &[("retry-after", "86400")], ""),
        after(3600)
    );
    // les autres 403 ne sont pas du quota ; `x-ratelimit-reset` est toujours envoyé
    assert_eq!(
        reset(
            forbidden,
            &[
                ("x-ratelimit-remaining", "12"),
                ("x-ratelimit-reset", "1000900")
            ],
            "blocked"
        ),
        None
    );
}

#[tokio::test]
async fn other_forbidden_answers_do_not_block() {
    let server = Server::start(|_| answer(403, r#"{"message":"Repository access blocked"}"#)).await;
    let api = server.api();
    assert_eq!(
        api.read_file(&repo(), SHA, "a", 10).await,
        Err(ApiError::AccessDenied)
    );
    assert_eq!(
        api.read_file(&repo(), SHA, "b", 10).await,
        Err(ApiError::AccessDenied)
    );
    assert_eq!(server.count(), 2);
}

#[test]
fn request_timeout_is_ten_seconds_or_what_remains() {
    let now = Instant::now();
    let secs = Duration::from_secs;
    assert_eq!(request_timeout(None, now), Some((secs(10), false)));
    assert_eq!(
        request_timeout(Some(now + secs(30)), now),
        Some((secs(10), false))
    );
    assert_eq!(
        request_timeout(Some(now + secs(4)), now),
        Some((secs(4), true))
    );
    assert_eq!(request_timeout(Some(now), now), None);
}

#[tokio::test]
async fn the_analysis_deadline_cuts_a_slow_request_and_forbids_new_ones() {
    let server = Server::start(|_| Answer {
        delay: Duration::from_secs(5),
        ..ok("late")
    })
    .await;
    let started = Instant::now();
    let api = server
        .client()
        .for_analysis(Some(started + Duration::from_millis(200)));
    assert_eq!(
        api.read_file(&repo(), SHA, "a", 10).await,
        Err(ApiError::DeadlineExceeded)
    );
    assert!(started.elapsed() < Duration::from_secs(4));
    assert_eq!(
        api.read_file(&repo(), SHA, "b", 10).await,
        Err(ApiError::DeadlineExceeded)
    );
    assert_eq!(server.count(), 1);
}

#[tokio::test]
async fn full_analysis_over_http_uses_the_canonical_name_and_reads_unusual_file_names() {
    let server = Server::start(|target| match target {
        "/repos/Old/App" => redirect_to("/repositories/7"),
        "/repositories/7" => repository("me/app", false, "public"),
        "/repos/me/app/commits/refs/heads/main" => ok(SHA),
        t if t.starts_with("/repos/me/app/contents/.github/workflows?") => {
            ok(r#"[{"name":"my ci é.yml","type":"file"}]"#)
        }
        t if t.starts_with("/repos/me/app/contents/.github/workflows/my%20ci%20%C3%A9.yml?") => {
            ok("jobs:\n  a:\n    steps:\n      - uses: o/branch-action@release/v1\n")
        }
        "/repos/o/branch-action" => repository("o/branch-action", false, "public"),
        // aucun tag de ce nom : repli sur la branche
        "/repos/o/branch-action/commits/refs/tags/release/v1" => answer(422, "{}"),
        "/repos/o/branch-action/commits/refs/heads/release/v1" => ok(SHA),
        t if t.starts_with("/repos/o/branch-action/contents/action.yml?") => {
            ok("name: Branch\nruns:\n  using: node24\n")
        }
        _ => answer(404, ""),
    })
    .await;
    let root = RepoName::new("Old", "App").unwrap();
    let mut source = GithubSource::new(server.api(), root);
    let graph = analyze(&mut source, &Limits::default(), OffsetDateTime::UNIX_EPOCH)
        .await
        .unwrap();

    assert_eq!(graph.source.name, "me/app");
    assert_eq!(graph.source.url, "https://github.com/me/app");
    assert_eq!(graph.source.revision, SHA);
    assert_eq!(graph.nodes.len(), 2);
    let entry = &graph.nodes[0];
    assert_eq!(entry.status, Status::Analyzed);
    assert_eq!(entry.name, "my ci é.yml");
    assert_eq!(entry.path.as_deref(), Some(".github/workflows/my ci é.yml"));
    assert_eq!(entry.namespace.as_deref(), Some("me/app"));
    assert_eq!(
        entry.url.as_deref(),
        Some(
            format!("https://github.com/me/app/blob/{SHA}/.github/workflows/my%20ci%20%C3%A9.yml")
                .as_str()
        )
    );
    assert_eq!(graph.nodes[1].name, "Branch");
    assert_eq!(graph.nodes[1].status, Status::Analyzed);
}

#[tokio::test]
async fn deadline_during_an_analysis_gives_timeout_not_a_failed_reference() {
    let server = Server::start(|target| match target {
        "/repos/o/r" => repository("o/r", false, "public"),
        "/repos/o/r/commits/refs/heads/main" => ok(SHA),
        t if t.contains("/contents/.github/workflows?") => {
            ok(r#"[{"name":"ci.yml","type":"file"}]"#)
        }
        t if t.contains("/contents/.github/workflows/ci.yml") => {
            ok("jobs:\n  a:\n    steps:\n      - uses: o/slow@v1\n")
        }
        _ => Answer {
            delay: Duration::from_secs(5),
            ..ok("{}")
        },
    })
    .await;
    let deadline = Some(Instant::now() + Duration::from_millis(500));
    let limits = Limits {
        deadline,
        ..Limits::default()
    };
    let mut source = GithubSource::new(server.client().for_analysis(deadline), repo());
    let graph = analyze(&mut source, &limits, OffsetDateTime::UNIX_EPOCH)
        .await
        .unwrap();
    assert!(graph.truncated);
    assert_eq!(
        graph.nodes[1].status,
        Status::NotAnalyzed(SkipReason::Timeout)
    );

    // avant tout workflow racine : erreur
    let slow = Server::start(|_| Answer {
        delay: Duration::from_secs(5),
        ..ok("{}")
    })
    .await;
    let deadline = Some(Instant::now() + Duration::from_millis(200));
    let mut source = GithubSource::new(slow.client().for_analysis(deadline), repo());
    assert_eq!(
        analyze(&mut source, &Limits::default(), OffsetDateTime::UNIX_EPOCH).await,
        Err(AnalysisError::Timeout)
    );
}

#[tokio::test]
async fn redirects_are_reported_even_when_the_destination_is_refused() {
    let server = Server::start(|target| match target {
        "/repos/o/r" => redirect_to("/repositories/1"),
        _ => answer(404, ""),
    })
    .await;
    let reply = server.api().repository(&repo()).await;
    assert_eq!(
        (reply.redirects, reply.result),
        (1, Err(ApiError::NotFound))
    );
}

#[tokio::test]
async fn a_missing_ref_is_remembered_and_the_branch_stays_readable_without_quota() {
    let server = Server::start(|target| match target {
        "/repos/o/r/commits/refs/tags/main" => answer(422, "{}"),
        "/repos/o/r/commits/refs/heads/main" => ok(SHA),
        _ => answer(429, ""),
    })
    .await;
    let client = server.client();
    let api = client.for_analysis(None);
    assert_eq!(
        api.resolve_ref(&repo(), "refs/tags/main").await,
        Err(ApiError::NotFound)
    );
    assert_eq!(
        api.resolve_ref(&repo(), "refs/heads/main").await,
        Ok(SHA.to_owned())
    );
    assert!(
        api.read_file(&repo(), SHA, "x", 10).await.is_err(),
        "quota épuisé"
    );
    let other = client.for_analysis(None);
    assert_eq!(
        other.resolve_ref(&repo(), "refs/tags/main").await,
        Err(ApiError::NotFound)
    );
    assert_eq!(
        other.resolve_ref(&repo(), "refs/heads/main").await,
        Ok(SHA.to_owned())
    );
    assert_eq!(server.count(), 3);
}

#[tokio::test]
async fn visibility_refs_and_absences_are_asked_again_after_they_expire() {
    let server = Server::start(|target| match target {
        "/repos/o/r" => repository("o/r", false, "public"),
        t if t.contains("/commits/") => ok(SHA),
        t if t.contains("missing") => answer(404, ""),
        _ => ok("content"),
    })
    .await;
    let client = GithubClient::for_tests_with_ttl(&server.url, Duration::from_millis(300));
    let api = client.for_analysis(None);
    for _ in 0..2 {
        for _ in 0..2 {
            api.repository(&repo()).await.result.unwrap();
            api.resolve_ref(&repo(), "refs/tags/v1").await.unwrap();
            assert!(api.read_file(&repo(), SHA, "missing", 10).await.is_err());
            api.read_file(&repo(), SHA, "kept", 10).await.unwrap();
        }
        tokio::time::sleep(Duration::from_millis(450)).await;
    }
    // 4 requêtes, puis 3 : seul le contenu d'un fichier, immuable, reste en cache
    assert_eq!(server.count(), 7);
}

#[tokio::test]
async fn the_deadline_also_cuts_a_body_that_stops_arriving() {
    let server = Server::start(|_| Answer {
        stall: true,
        ..ok(vec![b'a'; 100])
    })
    .await;
    let started = Instant::now();
    let api = server
        .client()
        .for_analysis(Some(started + Duration::from_millis(300)));
    assert_eq!(
        api.read_file(&repo(), SHA, "a", 1000).await,
        Err(ApiError::DeadlineExceeded)
    );
    assert!(started.elapsed() >= Duration::from_millis(300));
    assert!(started.elapsed() < Duration::from_secs(4));
}

#[tokio::test]
async fn a_private_referenced_repository_gets_no_ref_nor_content_request() {
    let server = Server::start(|target| match target {
        "/repos/o/r" => repository("o/r", false, "public"),
        "/repos/o/r/commits/refs/heads/main" => ok(SHA),
        t if t.contains("/contents/.github/workflows?") => {
            ok(r#"[{"name":"ci.yml","type":"file"}]"#)
        }
        t if t.contains("/contents/.github/workflows/ci.yml") => ok(
            "jobs:\n  a:\n    steps:\n      - uses: o/hidden@v1\n  b:\n    uses: o/hidden/.github/workflows/w.yml@v1\n",
        ),
        "/repos/o/hidden" => repository("o/hidden", true, "private"),
        _ => ok(SHA),
    })
    .await;
    let mut source = GithubSource::new(server.api(), repo());
    let graph = analyze(&mut source, &Limits::default(), OffsetDateTime::UNIX_EPOCH)
        .await
        .unwrap();
    let not_found = Status::Failed(crate::graph::FailureReason::RepositoryNotFound);
    assert_eq!(graph.nodes.len(), 3);
    assert!(graph.nodes[1..].iter().all(|n| n.status == not_found));
    let hidden: Vec<_> = server
        .targets()
        .into_iter()
        .filter(|t| t.contains("hidden") && !t.contains("/contents/.github/workflows/ci.yml"))
        .collect();
    assert_eq!(hidden, ["/repos/o/hidden"]);
}
