//! Erreurs du stockage. Aucune ne porte un identifiant ni un chemin : elles peuvent être
//! journalisées (ADR 0009 : un lien n'est jamais journalisé).

use std::fmt;
use std::io;

/// Limite atteinte à la création.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Full {
    /// Volume total.
    Volume,
    /// Nombre d'instantanés.
    Count,
}

#[derive(Debug)]
pub enum StoreError {
    /// Le document dépasse la taille maximale d'un instantané.
    TooLarge,
    /// Le document n'est pas du JSON.
    InvalidDocument(serde_json::Error),
    /// Stockage plein : on refuse, on n'évince rien.
    Full(Full),
    /// `formatVersion` que cette version ne sait pas lire. Le fichier est laissé en place.
    UnsupportedFormat(u32),
    /// Fichier illisible ou incohérent. Il est laissé en place.
    Corrupt(CorruptReason),
    /// Pas d'aléa pour tirer un identifiant.
    Random(getrandom::Error),
    Io(io::Error),
}

#[derive(Debug)]
pub enum CorruptReason {
    /// Plus gros que ce qu'un instantané peut occuper.
    TooBig,
    Json(serde_json::Error),
    /// Un nom de dépôt qui n'est pas `owner/repo`.
    Repository,
}

impl fmt::Display for StoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::TooLarge => f.write_str("document larger than a snapshot may be"),
            Self::InvalidDocument(error) => write!(f, "document is not JSON: {error}"),
            Self::Full(Full::Volume) => f.write_str("snapshot storage volume is full"),
            Self::Full(Full::Count) => f.write_str("snapshot count limit reached"),
            Self::UnsupportedFormat(version) => {
                write!(f, "unsupported snapshot format version {version}")
            }
            Self::Corrupt(CorruptReason::TooBig) => f.write_str("snapshot file is too big"),
            Self::Corrupt(CorruptReason::Json(error)) => {
                write!(f, "snapshot file is not readable: {error}")
            }
            Self::Corrupt(CorruptReason::Repository) => {
                f.write_str("snapshot file names an invalid repository")
            }
            Self::Random(error) => write!(f, "cannot draw a snapshot id: {error}"),
            Self::Io(error) => write!(f, "snapshot storage: {error}"),
        }
    }
}

impl std::error::Error for StoreError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::InvalidDocument(error) | Self::Corrupt(CorruptReason::Json(error)) => Some(error),
            Self::Random(error) => Some(error),
            Self::Io(error) => Some(error),
            _ => None,
        }
    }
}

impl From<io::Error> for StoreError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}
