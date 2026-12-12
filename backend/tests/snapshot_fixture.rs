//! Instantané de la version 1 du format, figé dans `tests/fixtures/snapshot-v1.json`
//! (ADR 0009, « Versions du format »). Ce fichier ne change plus : si le code ne sait plus le
//! lire, c'est le code qui est faux, ou la version du format qui doit monter. Le front lit le
//! même fichier dans sa propre PR.

use std::fs;
use std::sync::Arc;

use backend::github::RepoName;
use backend::snapshot::{Limits, SnapshotId, Store};
use serde_json::Value;
use time::macros::datetime;

const FIXTURE: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/snapshot-v1.json"
);
const ID: &str = "0123456789abcdef0123456789abcdef";

fn store_with_fixture() -> (tempfile::TempDir, Store) {
    let dir = tempfile::tempdir().unwrap();
    fs::copy(FIXTURE, dir.path().join(format!("{ID}.json"))).unwrap();
    // Avant l'échéance du fichier : la date réelle du test n'y change rien.
    let clock = Arc::new(|| datetime!(2026-12-11 08:00:00 UTC));
    let store = Store::open_with_clock(dir.path(), Limits::default(), clock).unwrap();
    (dir, store)
}

#[test]
fn the_version_1_snapshot_is_still_readable() {
    let (_dir, store) = store_with_fixture();
    let snapshot = store
        .read(SnapshotId::parse(ID).unwrap())
        .unwrap()
        .expect("l'instantané figé doit être relu");

    assert_eq!(snapshot.created_at, datetime!(2026-12-10 14:00:00 UTC));
    assert_eq!(snapshot.expires_at, datetime!(2027-03-10 14:00:00 UTC));
    let names: Vec<_> = snapshot
        .repositories
        .iter()
        .map(|r| r.name.full())
        .collect();
    assert_eq!(names, ["example-org/example-repo", "example-org/shared"]);
    assert_eq!(snapshot.repositories[0].id, 1234);
    assert_eq!(
        snapshot.repositories[0].name,
        RepoName::parse("example-org/example-repo").unwrap()
    );

    // Le document est renvoyé tel quel, sans repasser par les types du domaine.
    let file: Value = serde_json::from_str(&fs::read_to_string(FIXTURE).unwrap()).unwrap();
    let graph: Value = serde_json::from_str(snapshot.graph.get()).unwrap();
    assert_eq!(graph, file["graph"]);
    assert_eq!(graph["schemaVersion"], 1);
}

#[test]
fn the_fixture_graph_respects_the_contract() {
    let contract: Value = serde_saphyr::from_str(
        &fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../docs/api/openapi.yaml"
        ))
        .unwrap(),
    )
    .unwrap();
    let file: Value = serde_json::from_str(&fs::read_to_string(FIXTURE).unwrap()).unwrap();
    let schema = serde_json::json!({
        "$ref": "#/components/schemas/Graph",
        "components": contract["components"],
    });
    let validator = jsonschema::draft202012::options()
        .should_validate_formats(true)
        .build(&schema)
        .unwrap();
    let errors: Vec<String> = validator
        .iter_errors(&file["graph"])
        .map(|e| format!("{e} at {}", e.instance_path()))
        .collect();
    assert!(errors.is_empty(), "{errors:?}");
}

#[test]
fn the_fixture_is_removed_like_any_other_snapshot() {
    let (dir, _store) = store_with_fixture();
    let repository = RepoName::parse("Example-Org/Shared").unwrap();
    let report =
        backend::snapshot::admin::remove_repository(dir.path(), &repository, false).unwrap();
    assert_eq!((report.matched, report.removed), (1, 1));
}
