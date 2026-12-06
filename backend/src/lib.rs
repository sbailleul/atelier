//! Profil mémoire : allocation-conscious (ADR 0002).
#![forbid(unsafe_code)]

pub mod github;
pub mod graph;

use axum::{Json, Router, routing::get};
use serde::Serialize;

#[derive(Serialize)]
struct Health {
    status: &'static str,
}

async fn health() -> Json<Health> {
    Json(Health { status: "ok" })
}

pub fn app() -> Router {
    Router::new().route("/api/health", get(health))
}
