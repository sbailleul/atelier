//! Profil mémoire : allocation-conscious (ADR 0002).
#![forbid(unsafe_code)]

mod api;
pub mod github;
pub mod graph;
mod server;

use std::sync::Arc;

use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Serialize;

pub use api::{Config, Provider};
pub use server::serve;

#[derive(Serialize)]
struct Health {
    status: &'static str,
}

async fn health() -> Json<Health> {
    Json(Health { status: "ok" })
}

pub fn app<P: Provider>(provider: P, config: Config) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/analyses", post(api::create_analysis::<P>))
        .with_state(Arc::new(api::Service::new(provider, config)))
}
