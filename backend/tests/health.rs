use axum::{body::Body, http::Request, http::StatusCode};
use http_body_util::BodyExt;
use tower::ServiceExt;

#[tokio::test]
async fn health_returns_ok() {
    let request = Request::get("/api/health").body(Body::empty()).unwrap();
    let response = backend::app(
        backend::github::GithubClient::new(None).unwrap(),
        backend::Config::default(),
    )
    .unwrap()
    .oneshot(request)
    .await
    .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let body = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(&body[..], br#"{"status":"ok"}"#);
}
