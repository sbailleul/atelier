//! Tests du stockage, sur un dossier temporaire et une horloge manuelle.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::sync::{Arc, Mutex};

use time::{Duration, OffsetDateTime, macros::datetime};

use super::*;
use crate::github::{PublicRepository, RepoName};

const START: OffsetDateTime = datetime!(2026-12-10 14:00:00.789 UTC);
const GRAPH: &str = r#"{ "schemaVersion": 1,  "nodes": [], "note": "é" }"#;

/// Horloge que le test avance.
#[derive(Clone)]
struct Manual(Arc<Mutex<OffsetDateTime>>);

impl Manual {
    fn new() -> Self {
        Self(Arc::new(Mutex::new(START)))
    }

    fn advance(&self, by: Duration) {
        *self.0.lock().unwrap() += by;
    }

    fn clock(&self) -> Clock {
        let now = Arc::clone(&self.0);
        Arc::new(move || *now.lock().unwrap())
    }
}

fn open(dir: &Path, clock: &Manual, limits: Limits) -> Store {
    Store::open_with_clock(dir, limits, clock.clock()).unwrap()
}

fn repos() -> Vec<PublicRepository> {
    vec![
        PublicRepository {
            name: RepoName::parse("example-org/example-repo").unwrap(),
            id: 1234,
        },
        PublicRepository {
            name: RepoName::parse("actions/checkout").unwrap(),
            id: 5,
        },
    ]
}

fn file(dir: &Path, id: SnapshotId) -> std::path::PathBuf {
    dir.join(format!("{}.json", id.to_hex()))
}

fn names(dir: &Path) -> Vec<String> {
    let mut names: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

#[test]
fn a_snapshot_is_read_back_as_written() {
    let dir = tempfile::tempdir().unwrap();
    let store = open(dir.path(), &Manual::new(), Limits::default());
    let created = store.create(GRAPH.as_bytes(), &repos()).unwrap();

    assert_eq!(created.created_at, datetime!(2026-12-10 14:00:00 UTC));
    assert_eq!(created.expires_at, datetime!(2027-03-10 14:00:00 UTC));
    let snapshot = store.read(created.id).unwrap().unwrap();
    assert_eq!(snapshot.created_at, created.created_at);
    assert_eq!(snapshot.expires_at, created.expires_at);
    assert_eq!(snapshot.repositories, repos());
    assert_eq!(
        snapshot.graph.get(),
        GRAPH,
        "le document est conservé tel quel"
    );
}

#[test]
fn the_file_is_named_after_the_id_and_carries_the_format_version() {
    let dir = tempfile::tempdir().unwrap();
    let store = open(dir.path(), &Manual::new(), Limits::default());
    let id = store.create(GRAPH.as_bytes(), &repos()).unwrap().id;

    let hex = id.to_hex();
    assert_eq!(hex.len(), 32);
    assert_eq!(names(dir.path()), [format!("{hex}.json")]);
    let text = fs::read_to_string(file(dir.path(), id)).unwrap();
    let value: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(value["formatVersion"], 1);
    assert_eq!(value["createdAt"], "2026-12-10T14:00:00Z");
    assert_eq!(value["expiresAt"], "2027-03-10T14:00:00Z");
    assert_eq!(
        value["repositories"][0],
        serde_json::json!({"name": "example-org/example-repo", "id": 1234})
    );
    assert_eq!(value["graph"]["schemaVersion"], 1);
    let mode = fs::metadata(file(dir.path(), id))
        .unwrap()
        .permissions()
        .mode();
    assert_eq!(mode & 0o777, 0o600);
}

#[test]
fn two_snapshots_of_the_same_document_have_unrelated_ids() {
    let dir = tempfile::tempdir().unwrap();
    let store = open(dir.path(), &Manual::new(), Limits::default());
    let a = store.create(GRAPH.as_bytes(), &[]).unwrap().id;
    let b = store.create(GRAPH.as_bytes(), &[]).unwrap().id;
    assert_ne!(a, b);
}

#[test]
fn the_index_is_rebuilt_at_startup() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Manual::new();
    let store = open(dir.path(), &clock, Limits::default());
    let id = store.create(GRAPH.as_bytes(), &repos()).unwrap().id;
    let usage = store.usage();
    assert_eq!(usage.snapshots, 1);
    assert!(usage.bytes > GRAPH.len() as u64);
    drop(store);

    let reopened = open(dir.path(), &clock, Limits::default());
    assert_eq!(reopened.usage(), usage);
    assert!(reopened.read(id).unwrap().is_some());
}

#[test]
fn an_unknown_id_is_none() {
    let dir = tempfile::tempdir().unwrap();
    let store = open(dir.path(), &Manual::new(), Limits::default());
    let stranger = SnapshotId::random().unwrap();
    assert!(store.read(stranger).unwrap().is_none());
}

#[test]
fn a_snapshot_expires_90_days_after_creation_and_reading_does_not_extend_it() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Manual::new();
    let store = open(dir.path(), &clock, Limits::default());
    let id = store.create(GRAPH.as_bytes(), &[]).unwrap().id;

    clock.advance(Duration::days(89));
    let seen = store.read(id).unwrap().unwrap();
    assert_eq!(seen.expires_at, datetime!(2027-03-10 14:00:00 UTC));
    clock.advance(Duration::days(1) - Duration::seconds(1));
    assert!(store.read(id).unwrap().is_some());
    clock.advance(Duration::seconds(1));
    assert!(store.read(id).unwrap().is_none());
}

#[test]
fn an_expired_snapshot_is_deleted_when_read() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Manual::new();
    let store = open(dir.path(), &clock, Limits::default());
    let id = store.create(GRAPH.as_bytes(), &[]).unwrap().id;
    clock.advance(Duration::days(91));

    assert!(store.read(id).unwrap().is_none());
    assert!(!file(dir.path(), id).exists());
    assert_eq!(
        store.usage(),
        Usage {
            snapshots: 0,
            bytes: 0
        }
    );
}

#[test]
fn purge_removes_expired_snapshots_abandoned_temporary_files_and_forgets_deleted_ones() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Manual::new();
    let store = open(dir.path(), &clock, Limits::default());
    let old = store.create(GRAPH.as_bytes(), &[]).unwrap().id;
    clock.advance(Duration::days(40));
    let recent = store.create(GRAPH.as_bytes(), &[]).unwrap().id;
    let deleted = store.create(GRAPH.as_bytes(), &[]).unwrap().id;
    fs::remove_file(file(dir.path(), deleted)).unwrap();
    fs::write(dir.path().join("abandoned.tmp"), "half").unwrap();
    fs::write(dir.path().join("README"), "not ours").unwrap();
    clock.advance(Duration::days(51));

    assert_eq!(store.purge(), 2);
    assert!(!file(dir.path(), old).exists());
    assert!(file(dir.path(), recent).exists());
    assert_eq!(store.usage().snapshots, 1);
    let mut expected = ["README".to_owned(), format!("{}.json", recent.to_hex())];
    expected.sort();
    assert_eq!(names(dir.path()), expected);
}

#[test]
fn opening_purges() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Manual::new();
    let id = {
        let store = open(dir.path(), &clock, Limits::default());
        store.create(GRAPH.as_bytes(), &[]).unwrap().id
    };
    fs::write(dir.path().join("abandoned.tmp"), "half").unwrap();
    clock.advance(Duration::days(100));

    let store = open(dir.path(), &clock, Limits::default());
    assert!(!file(dir.path(), id).exists());
    assert!(names(dir.path()).is_empty());
    assert_eq!(store.usage().snapshots, 0);
}

#[test]
fn a_document_over_2_mib_is_refused_and_exactly_2_mib_is_accepted() {
    let dir = tempfile::tempdir().unwrap();
    let store = open(dir.path(), &Manual::new(), Limits::default());
    let document = |len: usize| format!("\"{}\"", "a".repeat(len - 2)).into_bytes();

    assert!(matches!(
        store.create(&document(MAX_DOCUMENT_BYTES + 1), &[]),
        Err(StoreError::TooLarge)
    ));
    assert!(names(dir.path()).is_empty());
    let created = store.create(&document(MAX_DOCUMENT_BYTES), &[]).unwrap();
    assert!(store.read(created.id).unwrap().is_some());
}

#[test]
fn a_document_that_is_not_json_is_refused_and_leaves_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let store = open(dir.path(), &Manual::new(), Limits::default());
    for document in [&b""[..], b"{", b"{} {}", b"\xff"] {
        assert!(
            matches!(
                store.create(document, &[]),
                Err(StoreError::InvalidDocument(_))
            ),
            "{document:?}"
        );
    }
    assert!(names(dir.path()).is_empty());
    assert_eq!(store.usage().snapshots, 0);
}

#[test]
fn the_snapshot_count_is_capped_without_evicting_anything() {
    let dir = tempfile::tempdir().unwrap();
    let limits = Limits {
        max_snapshots: 2,
        ..Limits::default()
    };
    let store = open(dir.path(), &Manual::new(), limits);
    let first = store.create(GRAPH.as_bytes(), &[]).unwrap().id;
    store.create(GRAPH.as_bytes(), &[]).unwrap();

    assert!(matches!(
        store.create(GRAPH.as_bytes(), &[]),
        Err(StoreError::Full(Full::Count))
    ));
    assert_eq!(names(dir.path()).len(), 2);
    assert!(store.read(first).unwrap().is_some());
}

#[test]
fn the_total_volume_is_capped_and_room_returns_with_the_purge() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Manual::new();
    let probe = open(dir.path(), &clock, Limits::default());
    probe.create(GRAPH.as_bytes(), &[]).unwrap();
    let one = probe.usage().bytes;
    drop(probe);
    for entry in fs::read_dir(dir.path()).unwrap() {
        fs::remove_file(entry.unwrap().path()).unwrap();
    }

    let limits = Limits {
        max_total_bytes: one * 2 + one / 2,
        max_snapshots: MAX_SNAPSHOTS,
    };
    let store = open(dir.path(), &clock, limits);
    store.create(GRAPH.as_bytes(), &[]).unwrap();
    store.create(GRAPH.as_bytes(), &[]).unwrap();
    assert!(matches!(
        store.create(GRAPH.as_bytes(), &[]),
        Err(StoreError::Full(Full::Volume))
    ));
    assert_eq!(store.usage().bytes, one * 2);

    clock.advance(Duration::days(91));
    store.purge();
    store.create(GRAPH.as_bytes(), &[]).unwrap();
}

#[test]
fn the_limits_default_to_one_gib_and_ten_thousand() {
    let limits = Limits::default();
    assert_eq!(limits.max_total_bytes, 1024 * 1024 * 1024);
    assert_eq!(limits.max_snapshots, 10_000);
    assert_eq!(Limits::with_total_mib(5).max_total_bytes, 5 * 1024 * 1024);
}

#[test]
fn an_unknown_format_version_is_an_error_and_the_file_stays() {
    let dir = tempfile::tempdir().unwrap();
    let id = SnapshotId::random().unwrap();
    fs::write(
        file(dir.path(), id),
        r#"{"formatVersion":2,"somethingNew":true}"#,
    )
    .unwrap();
    set_mtime(&file(dir.path(), id), START);

    let store = open(dir.path(), &Manual::new(), Limits::default());
    assert!(matches!(
        store.read(id),
        Err(StoreError::UnsupportedFormat(2))
    ));
    assert!(file(dir.path(), id).exists());
    // Il compte dans le volume, et la purge ne le supprime pas avant l'échéance estimée.
    assert_eq!(store.usage().snapshots, 1);
    assert_eq!(store.purge(), 0);
    assert!(file(dir.path(), id).exists());
}

fn set_mtime(path: &Path, at: OffsetDateTime) {
    fs::File::options()
        .write(true)
        .open(path)
        .unwrap()
        .set_modified(at.into())
        .unwrap();
}

#[test]
fn an_unreadable_file_expires_90_days_after_its_modification() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Manual::new();
    let unreadable = SnapshotId::random().unwrap();
    let future_format = SnapshotId::random().unwrap();
    let huge = SnapshotId::random().unwrap();
    fs::write(file(dir.path(), unreadable), "{ not json").unwrap();
    fs::write(file(dir.path(), future_format), r#"{"formatVersion":2}"#).unwrap();
    fs::write(file(dir.path(), huge), vec![b' '; 3 * 1024 * 1024]).unwrap();
    for id in [unreadable, future_format, huge] {
        set_mtime(&file(dir.path(), id), START);
    }
    let store = open(dir.path(), &clock, Limits::default());
    assert_eq!(store.usage().snapshots, 3);

    clock.advance(Duration::days(89));
    assert_eq!(store.purge(), 0);
    assert_eq!(store.usage().snapshots, 3);
    clock.advance(Duration::days(1) + Duration::seconds(1));
    assert_eq!(store.purge(), 3);
    assert_eq!(
        store.usage(),
        Usage {
            snapshots: 0,
            bytes: 0
        }
    );
    assert!(names(dir.path()).is_empty());
}

#[test]
fn an_unreadable_file_older_than_90_days_is_purged_when_the_store_opens() {
    let dir = tempfile::tempdir().unwrap();
    let id = SnapshotId::random().unwrap();
    fs::write(file(dir.path(), id), "garbage").unwrap();
    set_mtime(&file(dir.path(), id), START);
    let clock = Manual::new();
    clock.advance(Duration::days(91));

    let store = open(dir.path(), &clock, Limits::default());
    assert_eq!(store.usage().snapshots, 0);
    assert!(!file(dir.path(), id).exists());
}

#[test]
fn an_unreadable_file_is_an_error_that_does_not_reveal_the_id_and_stays() {
    let dir = tempfile::tempdir().unwrap();
    let id = SnapshotId::random().unwrap();
    fs::write(file(dir.path(), id), "{ not json").unwrap();

    let store = open(dir.path(), &Manual::new(), Limits::default());
    let error = store.read(id).unwrap_err();
    assert!(matches!(error, StoreError::Corrupt(CorruptReason::Json(_))));
    assert!(!format!("{error} {error:?}").contains(&id.to_hex()));
    assert!(file(dir.path(), id).exists());
}

#[test]
fn a_file_with_an_invalid_repository_is_corrupt() {
    let dir = tempfile::tempdir().unwrap();
    let id = SnapshotId::random().unwrap();
    fs::write(
        file(dir.path(), id),
        r#"{"formatVersion":1,"createdAt":"2026-12-10T14:00:00Z","expiresAt":"2999-01-01T00:00:00Z",
            "repositories":[{"name":"../etc","id":1}],"graph":{}}"#,
    )
    .unwrap();
    let store = open(dir.path(), &Manual::new(), Limits::default());
    assert!(matches!(
        store.read(id),
        Err(StoreError::Corrupt(CorruptReason::Repository))
    ));
}

#[test]
fn a_file_over_the_size_a_snapshot_can_have_is_not_loaded() {
    let dir = tempfile::tempdir().unwrap();
    let id = SnapshotId::random().unwrap();
    fs::write(file(dir.path(), id), vec![b' '; 3 * 1024 * 1024]).unwrap();

    let store = open(dir.path(), &Manual::new(), Limits::default());
    assert!(matches!(
        store.read(id),
        Err(StoreError::Corrupt(CorruptReason::TooBig))
    ));
}

#[test]
fn files_that_are_not_snapshots_are_ignored() {
    let dir = tempfile::tempdir().unwrap();
    for name in [
        "notes.json",
        "0123456789ABCDEF0123456789ABCDEF.json",
        "0123456789abcdef0123456789abcdef.json.bak",
        "0123456789abcdef0123456789abcde.json",
    ] {
        fs::write(dir.path().join(name), "{}").unwrap();
    }
    fs::create_dir(dir.path().join("0123456789abcdef0123456789abcdef.json")).unwrap();

    let store = open(dir.path(), &Manual::new(), Limits::default());
    assert_eq!(
        store.usage(),
        Usage {
            snapshots: 0,
            bytes: 0
        }
    );
}

#[test]
fn a_symbolic_link_is_not_followed() {
    let dir = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    let target = outside.path().join("secret");
    fs::write(&target, "{}").unwrap();
    let id = SnapshotId::random().unwrap();
    std::os::unix::fs::symlink(&target, file(dir.path(), id)).unwrap();

    let store = open(dir.path(), &Manual::new(), Limits::default());
    assert_eq!(store.usage().snapshots, 0);
    assert!(store.read(id).unwrap().is_none());
}

#[test]
fn a_directory_that_is_missing_or_not_writable_fails_the_start() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Manual::new();
    let missing = dir.path().join("absent");
    assert!(Store::open_with_clock(&missing, Limits::default(), clock.clock()).is_err());
    let plain_file = dir.path().join("file");
    fs::write(&plain_file, "").unwrap();
    assert!(Store::open_with_clock(&plain_file, Limits::default(), clock.clock()).is_err());

    let locked = dir.path().join("locked");
    fs::create_dir(&locked).unwrap();
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o500)).unwrap();
    // Le superutilisateur écrit malgré tout : le test ne vaut que pour un utilisateur ordinaire.
    if fs::File::create(locked.join("x")).is_err() {
        assert!(Store::open_with_clock(&locked, Limits::default(), clock.clock()).is_err());
    }
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o700)).unwrap();
}

#[test]
fn a_failed_write_leaves_no_file_behind() {
    let dir = tempfile::tempdir().unwrap();
    let store = open(dir.path(), &Manual::new(), Limits::default());
    // Le dossier disparaît : l'écriture échoue, sans panique ni entrée dans l'index.
    let path = dir.path().to_path_buf();
    drop(dir);
    assert!(matches!(
        store.create(GRAPH.as_bytes(), &[]),
        Err(StoreError::Io(_))
    ));
    assert_eq!(store.usage().snapshots, 0);
    assert!(!path.exists());
}

#[test]
fn concurrent_creations_respect_the_count_limit() {
    let dir = tempfile::tempdir().unwrap();
    let limits = Limits {
        max_snapshots: 5,
        ..Limits::default()
    };
    let store = Arc::new(open(dir.path(), &Manual::new(), limits));
    let created: usize = (0..8)
        .map(|_| {
            let store = Arc::clone(&store);
            std::thread::spawn(move || store.create(GRAPH.as_bytes(), &[]).is_ok())
        })
        .collect::<Vec<_>>()
        .into_iter()
        .map(|handle| usize::from(handle.join().unwrap()))
        .sum();
    assert_eq!(created, 5);
    assert_eq!(names(dir.path()).len(), 5);
    assert_eq!(store.usage().snapshots, 5);
}

#[test]
fn contains_is_true_only_for_a_live_snapshot_whose_file_is_there() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Manual::new();
    let store = open(dir.path(), &clock, Limits::default());
    let id = store.create(GRAPH.as_bytes(), &repos()).unwrap().id;
    assert!(store.contains(id));
    assert!(!store.contains(SnapshotId::random().unwrap()));

    fs::remove_file(file(dir.path(), id)).unwrap();
    assert!(!store.contains(id), "retiré à la main");

    let kept = store.create(GRAPH.as_bytes(), &repos()).unwrap().id;
    clock.advance(RETENTION);
    assert!(!store.contains(kept), "échu");
    assert!(file(dir.path(), kept).exists(), "contains ne supprime rien");
}
