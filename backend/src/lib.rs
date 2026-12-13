//! Profil mémoire : allocation-conscious (ADR 0002).
#![forbid(unsafe_code)]

mod api;
mod contract;
pub mod github;
pub mod graph;
mod server;
pub mod snapshot;

use std::fmt;
use std::sync::Arc;

use axum::{Json, Router};
use serde::Serialize;
use snapshot::StoreError;
use utoipa::ToSchema;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

pub use api::{
    Config, ConfigError, Provider, SnapshotConfig, VerificationConfig, snapshot_dir_from_env,
};
pub use contract::openapi;
pub use server::{ConnectionLimits, serve};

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
        .routes(routes!(api::snapshots::create_snapshot))
        .routes(routes!(api::snapshots::read_snapshot))
}

/// Le service ne démarre pas.
#[derive(Debug)]
pub enum StartupError {
    /// Le dossier des instantanés est inutilisable.
    Snapshots(StoreError),
    /// Le partage est configuré, mais aucun runtime Tokio ne peut lancer la purge.
    NoRuntime,
}

impl fmt::Display for StartupError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Snapshots(error) => write!(f, "cannot use the snapshot directory: {error}"),
            Self::NoRuntime => f.write_str("sharing needs a Tokio runtime to purge snapshots"),
        }
    }
}

impl std::error::Error for StartupError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Snapshots(error) => Some(error),
            Self::NoRuntime => None,
        }
    }
}

/// Construit le service. Avec le partage configuré, ouvre le dossier des instantanés (appel
/// bloquant : il le parcourt) et lance la purge horaire, ce qui demande un runtime Tokio.
///
/// # Errors
/// Dossier des instantanés inutilisable, ou partage sans runtime Tokio.
pub fn app<P: Provider>(provider: P, config: Config) -> Result<Router, StartupError> {
    let sharing = config.sharing();
    if sharing && tokio::runtime::Handle::try_current().is_err() {
        return Err(StartupError::NoRuntime);
    }
    let service = Arc::new(api::Service::new(provider, config).map_err(StartupError::Snapshots)?);
    if sharing {
        // Elle se termine avec le service : elle ne retient que le stockage, sans le posséder.
        service.spawn_purge();
    }
    let (router, _) = router::<P>().split_for_parts();
    Ok(router.with_state(service))
}
