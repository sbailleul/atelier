//! `docs/api/openapi.yaml` est produit à partir du code
//! ([ADR 0010](../../docs/adr/0010-contrat-genere-depuis-le-code.md)).
//! Avec `UPDATE_OPENAPI` défini, le fichier est réécrit au lieu d'être comparé.

use backend::graph::{FailureReason, Limits, SkipReason, Status};
use serde_json::{Value, json};

const PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../docs/api/openapi.yaml");
const HEADER: &str = "\
# Fichier généré à partir du code du back : ne pas modifier.
# Génération : voir le README.
";

fn document() -> Value {
    serde_json::to_value(backend::openapi()).unwrap()
}

#[test]
fn the_versioned_contract_is_the_one_the_code_produces() {
    let expected = format!("{HEADER}{}", backend::openapi().to_yaml().unwrap());
    if std::env::var_os("UPDATE_OPENAPI").is_some() {
        std::fs::write(PATH, expected).unwrap();
        return;
    }
    let versioned = std::fs::read_to_string(PATH).unwrap();
    // Sans `assert_eq!`, qui afficherait deux fois tout le document.
    assert!(
        versioned == expected,
        "docs/api/openapi.yaml n'est pas à jour : le régénérer (voir le README)"
    );
}

/// Chemins des schémas qui admettent `null` : un champ absent quand il est vide ne le vaut
/// jamais.
fn null_types(value: &Value, path: &str, found: &mut Vec<String>) {
    match value {
        Value::Object(map) => {
            let nullable = match map.get("type") {
                Some(Value::String(name)) => name == "null",
                Some(Value::Array(names)) => names.iter().any(|name| name == "null"),
                _ => false,
            };
            if nullable {
                found.push(path.to_owned());
            }
            for (key, child) in map {
                null_types(child, &format!("{path}/{key}"), found);
            }
        }
        Value::Array(items) => {
            for (index, child) in items.iter().enumerate() {
                null_types(child, &format!("{path}/{index}"), found);
            }
        }
        _ => {}
    }
}

#[test]
fn no_schema_accepts_null() {
    let mut found = Vec::new();
    null_types(&document(), "", &mut found);
    assert!(found.is_empty(), "{found:?}");
}

#[test]
fn the_declared_bounds_are_the_ones_the_walk_applies() {
    let document = document();
    let graph = &document["components"]["schemas"]["Graph"]["properties"];
    let limits = Limits::default();
    assert_eq!(graph["nodes"]["maxItems"], limits.max_nodes);
    assert_eq!(graph["edges"]["maxItems"], limits.max_edges);
}

/// Le schéma `NodeStatus` est écrit à part de `Status` : les deux doivent s'accorder.
#[test]
fn the_declared_node_statuses_are_the_serialized_ones() {
    let serialized: Vec<Value> = [
        Status::Analyzed,
        Status::NotAnalyzed(SkipReason::Timeout),
        Status::Failed(FailureReason::Unreadable),
    ]
    .into_iter()
    .map(|status| serde_json::to_value(status).unwrap()["status"].clone())
    .collect();
    assert_eq!(
        document()["components"]["schemas"]["NodeStatus"]["properties"]["status"]["enum"],
        json!(serialized)
    );
}
