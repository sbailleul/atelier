//! Identifiants déterministes (ADR 0003) : empreinte SHA-256 de l'identité, tronquée à 128 bits.
//! `DefaultHasher` n'est pas utilisé : son algorithme n'est pas garanti stable d'une version
//! de Rust à l'autre.

use sha2::{Digest, Sha256};

fn digest(prefix: char, fields: &[Option<&str>]) -> String {
    let mut hasher = Sha256::new();
    for field in fields {
        // Longueur puis octets : « ab » + « c » et « a » + « bc » donnent des empreintes
        // distinctes ; un octet de présence distingue `None` de `Some("")`.
        match field {
            Some(text) => {
                hasher.update([1]);
                hasher.update((text.len() as u64).to_be_bytes());
                hasher.update(text.as_bytes());
            }
            None => hasher.update([0]),
        }
    }
    let hash = hasher.finalize();
    let mut id = String::with_capacity(33);
    id.push(prefix);
    for byte in &hash[..16] {
        for nibble in [byte >> 4, byte & 0x0f] {
            id.push(char::from_digit(u32::from(nibble), 16).unwrap_or('0'));
        }
    }
    id
}

pub(crate) fn node_id(fields: &[Option<&str>]) -> String {
    digest('n', fields)
}

pub(crate) fn edge_id(from: &str, to: &str, kind: &str) -> String {
    digest('e', &[Some(from), Some(to), Some(kind)])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic_and_unambiguous() {
        assert_eq!(
            node_id(&[Some("a"), Some("bc")]),
            node_id(&[Some("a"), Some("bc")])
        );
        assert_ne!(
            node_id(&[Some("ab"), Some("c")]),
            node_id(&[Some("a"), Some("bc")])
        );
        assert_ne!(node_id(&[Some("")]), node_id(&[None]));
        assert_eq!(node_id(&[Some("x")]).len(), 33);
    }

    #[test]
    fn known_vector_is_stable() {
        // Garde-fou : changer d'algorithme ou de format changerait les id déjà vus par les clients.
        assert_eq!(
            node_id(&[Some("github")]),
            "ncd44901e24fc31dc7133fbf66a861bb2"
        );
    }
}
