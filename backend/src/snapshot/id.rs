//! Identifiant d'un instantané : 128 bits aléatoires, 32 caractères hexadécimaux minuscules
//! ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md)).

use std::fmt::{self, Write as _};

/// Valeur secrète : qui la détient peut lire l'instantané. Elle sert de nom de fichier, donc
/// seule la forme `^[0-9a-f]{32}$` est acceptée (aucune traversée de chemin possible).
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct SnapshotId([u8; 16]);

// Masqué : un futur `{:?}` ne doit pas journaliser l'identifiant, qui vaut accès.
impl fmt::Debug for SnapshotId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SnapshotId(..)")
    }
}

impl SnapshotId {
    /// Tiré du générateur du système, dérivé ni du contenu ni d'un compteur.
    ///
    /// # Errors
    /// Le système ne fournit pas d'aléa.
    pub fn random() -> Result<Self, getrandom::Error> {
        let mut bytes = [0; 16];
        getrandom::fill(&mut bytes)?;
        Ok(Self(bytes))
    }

    /// Lit exactement `^[0-9a-f]{32}$`.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        parse_hex(text).map(Self)
    }

    #[must_use]
    pub fn to_hex(self) -> String {
        hex_of(&self.0)
    }
}

/// Lit exactement `^[0-9a-f]{32}$`. Partagé avec l'identifiant d'analyse, qui a la même forme
/// sans être le même type.
pub(crate) fn parse_hex(text: &str) -> Option<[u8; 16]> {
    let text = text.as_bytes();
    if text.len() != 32 {
        return None;
    }
    let mut bytes = [0; 16];
    let (pairs, _) = text.as_chunks::<2>();
    for (byte, [high, low]) in bytes.iter_mut().zip(pairs) {
        *byte = (nibble(*high)? << 4) | nibble(*low)?;
    }
    Some(bytes)
}

/// 32 caractères hexadécimaux minuscules.
pub(crate) fn hex_of(bytes: &[u8; 16]) -> String {
    bytes.iter().fold(String::with_capacity(32), |mut hex, b| {
        // Écrire dans une `String` ne peut pas échouer.
        let _ = write!(hex, "{b:02x}");
        hex
    })
}

fn nibble(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEX: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn parses_and_writes_back_the_same_text() {
        let id = SnapshotId::parse(HEX).unwrap();
        assert_eq!(id.to_hex(), HEX);
    }

    #[test]
    fn rejects_anything_but_32_lowercase_hex_characters() {
        for text in [
            "",
            "0123456789abcdef0123456789abcde",
            "0123456789abcdef0123456789abcdef0",
            "0123456789ABCDEF0123456789ABCDEF",
            "0123456789abcdef0123456789abcdeg",
            "../../etc/passwd0123456789abcdef",
            "0123456789abcdef0123456789abcd/.",
            "0123456789abcdef0123456789abcdé",
            " 123456789abcdef0123456789abcdef",
            "0123456789abcdef0123456789abcde\n",
            "+123456789abcdef0123456789abcdef",
        ] {
            assert!(SnapshotId::parse(text).is_none(), "{text:?}");
        }
    }

    #[test]
    fn random_ids_are_distinct_and_well_formed() {
        let a = SnapshotId::random().unwrap();
        let b = SnapshotId::random().unwrap();
        assert_ne!(a, b);
        let hex = a.to_hex();
        assert_eq!(SnapshotId::parse(&hex), Some(a));
    }

    #[test]
    fn debug_does_not_reveal_the_id() {
        let id = SnapshotId::parse(HEX).unwrap();
        let text = format!("{id:?} {:?}", Some(id));
        assert!(!text.contains("0123"), "{text}");
        assert_eq!(format!("{id:?}"), "SnapshotId(..)");
    }
}
