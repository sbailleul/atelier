//! Service HTTP : connexions bornées, délai de réception des en-têtes, arrêt borné dans le temps
//! ([ADR 0005](../../docs/adr/0005-bornes-et-debit.md), « Connexions »).

use std::convert::Infallible;
use std::future::Future;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::extract::ConnectInfo;
use axum::http::Request;
use hyper::body::Incoming;
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::server::graceful::GracefulShutdown;
use tokio::net::TcpListener;
use tokio::sync::Semaphore;
use tower::ServiceExt;

/// Bornes des connexions entrantes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ConnectionLimits {
    /// Temps accordé à la réception des en-têtes d'une requête, depuis l'ouverture de la
    /// connexion ou la fin de la réponse précédente. Passé ce délai, la connexion est fermée.
    pub header_timeout: Duration,
    /// Connexions simultanées, toutes adresses confondues. Au plafond, le service cesse
    /// d'accepter : les suivantes attendent dans la file du système jusqu'à une place libre.
    pub max_connections: usize,
}

impl Default for ConnectionLimits {
    fn default() -> Self {
        Self {
            header_timeout: Duration::from_secs(10),
            max_connections: 1024,
        }
    }
}

/// Sert `app` jusqu'à `shutdown`, puis laisse `grace` aux requêtes en cours.
///
/// # Errors
/// Erreur d'écoute.
pub async fn serve(
    listener: TcpListener,
    app: Router,
    shutdown: impl Future<Output = ()> + Send + 'static,
    grace: Duration,
    limits: ConnectionLimits,
) -> std::io::Result<()> {
    let graceful = GracefulShutdown::new();
    let places = Arc::new(Semaphore::new(limits.max_connections));
    let accepting = accept_loop(&listener, &app, &graceful, &places, limits.header_timeout);
    tokio::select! {
        result = accepting => result,
        () = shutdown => {
            // Plus aucune connexion acceptée ; les requêtes en cours ont `grace` pour finir.
            drop(listener);
            tokio::select! {
                () = graceful.shutdown() => {}
                () = tokio::time::sleep(grace) => {}
            }
            Ok(())
        }
    }
}

async fn accept_loop(
    listener: &TcpListener,
    app: &Router,
    graceful: &GracefulShutdown,
    places: &Arc<Semaphore>,
    header_timeout: Duration,
) -> std::io::Result<()> {
    loop {
        // La place est prise avant d'accepter : au plafond, aucun descripteur de plus n'est
        // consommé. Le sémaphore n'est jamais fermé.
        let Ok(place) = places.clone().acquire_owned().await else {
            return Ok(());
        };
        let (stream, remote) = match listener.accept().await {
            Ok(accepted) => accepted,
            Err(error) if is_per_connection(&error) => continue,
            Err(error) if is_resource_exhaustion(&error) => {
                // Descripteurs épuisés : attendre plutôt que tourner à vide.
                tokio::time::sleep(Duration::from_millis(100)).await;
                continue;
            }
            Err(error) => return Err(error),
        };
        let app = app.clone();
        let service = service_fn(move |mut request: Request<Incoming>| {
            request
                .extensions_mut()
                .insert(ConnectInfo::<SocketAddr>(remote));
            let app = app.clone();
            async move {
                Ok::<_, Infallible>(
                    app.oneshot(request.map(axum::body::Body::new))
                        .await
                        .unwrap_or_else(|never| match never {}),
                )
            }
        });
        let connection = http1::Builder::new()
            .timer(TokioTimer::new())
            .header_read_timeout(header_timeout)
            .serve_connection(TokioIo::new(stream), service);
        let connection = graceful.watch(connection);
        tokio::spawn(async move {
            // Une connexion en échec (client parti, délai des en-têtes) n'a rien à signaler.
            let _ = connection.await;
            drop(place);
        });
    }
}

/// Échec propre à la connexion refusée : la suivante n'est pas concernée.
fn is_per_connection(error: &std::io::Error) -> bool {
    use std::io::ErrorKind::{ConnectionAborted, ConnectionRefused, ConnectionReset};
    matches!(
        error.kind(),
        ConnectionAborted | ConnectionRefused | ConnectionReset
    )
}

/// Descripteurs ou mémoire épuisés (`EMFILE`, `ENFILE`, `ENOMEM`).
fn is_resource_exhaustion(error: &std::io::Error) -> bool {
    matches!(error.raw_os_error(), Some(12 | 23 | 24))
}
