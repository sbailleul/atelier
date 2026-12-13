//! Bornes des connexions entrantes (ADR 0005, « Connexions »), sur un vrai socket.

use std::net::SocketAddr;
use std::time::{Duration, Instant};

use backend::ConnectionLimits;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const HEALTH: &[u8] = b"GET /api/health HTTP/1.1\r\nHost: test\r\n\r\n";

/// Démarre le service avec ces bornes ; l'arrêt se fait en lâchant le retour.
async fn start(limits: ConnectionLimits) -> (SocketAddr, tokio::sync::oneshot::Sender<()>) {
    let app = backend::app(
        backend::github::GithubClient::new(None).unwrap(),
        backend::Config::default(),
    )
    .unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    tokio::spawn(backend::serve(
        listener,
        app,
        async move {
            let _ = stopped.await;
        },
        Duration::from_secs(1),
        limits,
    ));
    (address, stop)
}

/// Lit jusqu'à avoir une réponse complète d'état 200 (la réponse de `/api/health` est courte).
async fn read_ok(stream: &mut TcpStream) -> String {
    let mut received = Vec::new();
    let mut chunk = [0u8; 1024];
    loop {
        let n = stream.read(&mut chunk).await.unwrap();
        assert!(n > 0, "connexion fermée sans réponse complète");
        received.extend_from_slice(&chunk[..n]);
        let text = String::from_utf8_lossy(&received).into_owned();
        if text.ends_with(r#"{"status":"ok"}"#) {
            return text;
        }
    }
}

#[tokio::test]
async fn a_request_is_served_normally_within_the_limits() {
    let (address, _stop) = start(ConnectionLimits::default()).await;
    let mut stream = TcpStream::connect(address).await.unwrap();
    stream.write_all(HEALTH).await.unwrap();
    assert!(read_ok(&mut stream).await.starts_with("HTTP/1.1 200"));
}

#[tokio::test]
async fn slow_headers_are_cut_after_the_timeout() {
    let (address, _stop) = start(ConnectionLimits {
        header_timeout: Duration::from_millis(300),
        ..ConnectionLimits::default()
    })
    .await;
    let mut stream = TcpStream::connect(address).await.unwrap();
    // Les en-têtes ne sont jamais terminés : le client goutte à goutte, ou se tait.
    stream
        .write_all(b"GET /api/health HTTP/1.1\r\nHost: te")
        .await
        .unwrap();
    let started = Instant::now();
    let mut rest = Vec::new();
    let end = tokio::time::timeout(Duration::from_secs(5), stream.read_to_end(&mut rest)).await;
    assert!(end.is_ok(), "le service n'a pas fermé la connexion");
    assert!(started.elapsed() >= Duration::from_millis(250));
    assert!(started.elapsed() < Duration::from_secs(3));
    assert!(
        !String::from_utf8_lossy(&rest).contains("200 OK"),
        "aucune réponse de succès pour une requête incomplète"
    );
}

#[tokio::test]
async fn a_client_that_sends_headers_in_time_is_not_cut() {
    let (address, _stop) = start(ConnectionLimits {
        header_timeout: Duration::from_millis(500),
        ..ConnectionLimits::default()
    })
    .await;
    let mut stream = TcpStream::connect(address).await.unwrap();
    stream.write_all(&HEALTH[..20]).await.unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;
    stream.write_all(&HEALTH[20..]).await.unwrap();
    assert!(read_ok(&mut stream).await.starts_with("HTTP/1.1 200"));
}

#[tokio::test]
async fn connections_beyond_the_ceiling_wait_for_a_free_place() {
    let (address, _stop) = start(ConnectionLimits {
        max_connections: 2,
        ..ConnectionLimits::default()
    })
    .await;
    // Deux connexions inactives occupent toutes les places.
    let first = TcpStream::connect(address).await.unwrap();
    let _second = TcpStream::connect(address).await.unwrap();
    // Laisse au service le temps de les accepter.
    tokio::time::sleep(Duration::from_millis(100)).await;

    let mut third = TcpStream::connect(address).await.unwrap();
    third.write_all(HEALTH).await.unwrap();
    let mut chunk = [0u8; 1024];
    let early = tokio::time::timeout(Duration::from_millis(500), third.read(&mut chunk)).await;
    assert!(
        early.is_err(),
        "la troisième connexion ne doit pas être servie"
    );

    // Une place se libère : la troisième est servie, sans nouvelle requête.
    drop(first);
    let response = tokio::time::timeout(Duration::from_secs(5), read_ok(&mut third))
        .await
        .expect("la troisième connexion doit être servie une fois la place libérée");
    assert!(response.starts_with("HTTP/1.1 200"));
}

#[tokio::test]
async fn a_finished_connection_frees_its_place() {
    let (address, _stop) = start(ConnectionLimits {
        max_connections: 1,
        ..ConnectionLimits::default()
    })
    .await;
    for _ in 0..3 {
        let mut stream = TcpStream::connect(address).await.unwrap();
        stream.write_all(HEALTH).await.unwrap();
        tokio::time::timeout(Duration::from_secs(5), read_ok(&mut stream))
            .await
            .expect("chaque connexion, tour à tour, est servie");
    }
}
