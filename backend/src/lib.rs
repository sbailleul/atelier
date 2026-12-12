//! Profil mémoire : allocation-conscious (ADR 0002).
#![forbid(unsafe_code)]

mod api;
mod contract;
pub mod github;
pub mod graph;
mod server;
pub mod snapshot;

use std::sync::Arc;

use axum::{Json, Router};
use serde::Serialize;
use utoipa::ToSchema;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

pub use api::{Config, Provider};
pub use contract::openapi;
pub use server::serve;

#[derive(Serialize, ToSchema)]
struct Health {
    #[schema(inline)]
    status: HealthStatus,
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
enum HealthStatus {
    Ok,
}

/// État de l'API
#[utoipa::path(
    get,
    path = "/api/health",
    responses((status = 200, description = "L'API répond", body = Health))
)]
async fn health() -> Json<Health> {
    Json(Health {
        status: HealthStatus::Ok,
    })
}

/// Routes et documentation, communes à [`app`] et [`openapi`].
fn router<P: Provider>() -> OpenApiRouter<Arc<api::Service<P>>> {
    OpenApiRouter::with_openapi(contract::base())
        .routes(routes!(health))
        .routes(routes!(api::create_analysis))
}

pub fn app<P: Provider>(provider: P, config: Config) -> Router {
    let (router, _) = router::<P>().split_for_parts();
    router.with_state(Arc::new(api::Service::new(provider, config)))
}
