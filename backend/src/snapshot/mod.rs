//! Stockage des instantanés partageables, sans HTTP
//! ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md)) : un fichier JSON par
//! instantané, écriture atomique, index en mémoire, purge à 90 jours fixes, plafonds, et les
//! commandes de retrait de l'exploitant.
//!
//! Le service HTTP s'en sert pour `POST /api/snapshots` et `GET /api/snapshots/{id}`.

pub mod admin;
pub mod cli;
mod error;
mod id;
mod store;
#[cfg(test)]
mod tests;

pub use error::{CorruptReason, Full, StoreError};
pub use id::SnapshotId;
pub(crate) use id::{hex_of, parse_hex};
pub use store::{
    Clock, Created, DEFAULT_MAX_TOTAL_MIB, FORMAT_VERSION, Limits, MAX_DOCUMENT_BYTES,
    MAX_SNAPSHOTS, RETENTION, Snapshot, Store, Usage,
};
