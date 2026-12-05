//! Profil mémoire : allocation-conscious (ADR 0002).
#![forbid(unsafe_code)]

use tokio::signal::unix::{SignalKind, signal};

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let addr = std::env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8081".to_owned());
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    println!("listening on {addr}");
    let mut terminate = signal(SignalKind::terminate())?;
    axum::serve(listener, backend::app())
        .with_graceful_shutdown(async move {
            terminate.recv().await;
        })
        .await
}
