//! Profil mémoire : allocation-conscious (ADR 0002).
#![forbid(unsafe_code)]

use std::process::ExitCode;
use std::time::Duration;

use backend::Config;
use backend::github::GithubClient;
use backend::snapshot;
use tokio::signal::unix::{SignalKind, signal};

/// Un peu plus que la durée maximale d'une analyse.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(35);

#[tokio::main]
async fn main() -> Result<ExitCode, Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Some((command, rest)) = args.split_first()
        && command == "snapshots"
    {
        // Commande de l'exploitant : ne démarre pas le service.
        let dir = std::env::var_os("SNAPSHOT_DIR");
        let code = snapshot::cli::run(
            rest,
            dir.as_deref(),
            &mut std::io::stdout(),
            &mut std::io::stderr(),
        );
        return Ok(ExitCode::from(code));
    }
    let addr = std::env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8081".to_owned());
    let github = GithubClient::from_env()?;
    if !github.is_authenticated() {
        eprintln!("warning: GITHUB_TOKEN is not set, GitHub allows 60 requests per hour");
    }
    let config = Config {
        trust_client_ip: std::env::var("TRUST_CLIENT_IP_HEADER").is_ok_and(|v| v == "true"),
        ..Config::default()
    };
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    println!("listening on {addr}");
    let mut terminate = signal(SignalKind::terminate())?;
    let shutdown = async move {
        terminate.recv().await;
    };
    backend::serve(
        listener,
        backend::app(github, config),
        shutdown,
        SHUTDOWN_GRACE,
    )
    .await?;
    Ok(ExitCode::SUCCESS)
}
