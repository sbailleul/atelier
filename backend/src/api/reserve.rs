//! Analyses en attente de partage
//! ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md)) : le serveur garde le
//! document qu'il a produit, le client ne le fournit jamais. En mémoire, perdue au redémarrage.
//!
//! L'`analysisId` permet de publier un résultat : il n'est jamais journalisé.

use std::fmt::Write as _;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::Bytes;
use moka::Expiry;
use moka::policy::EvictionPolicy;
use moka::sync::Cache;
use utoipa::ToSchema;

use crate::github::PublicRepository;

/// Document JSON le plus gros qu'un instantané accepte ; au-delà, pas d'`analysisId`.
const MAX_DOCUMENT_BYTES: usize = 2 * 1024 * 1024;
/// Taille de la réserve.
pub(super) const RESERVE_BYTES: u64 = 64 * 1024 * 1024;

// Tirés du générateur du système, écrits en hexadécimal minuscule.
/// 128 bits aléatoires en hexadécimal
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, ToSchema)]
#[schema(as = OpaqueId, value_type = String, pattern = "^[0-9a-f]{32}$")]
pub(super) struct AnalysisId([u8; 16]);

impl AnalysisId {
    /// Réservé aux tests : relit l'identifiant d'une réponse.
    #[cfg(test)]
    pub(super) fn from_hex(hex: &str) -> Self {
        Self(u128::from_str_radix(hex, 16).unwrap().to_be_bytes())
    }

    fn random() -> Result<Self, getrandom::Error> {
        let mut bytes = [0; 16];
        getrandom::fill(&mut bytes)?;
        Ok(Self(bytes))
    }

    pub(super) fn to_hex(self) -> String {
        self.0.iter().fold(String::with_capacity(32), |mut hex, b| {
            // Écrire dans une `String` ne peut pas échouer.
            let _ = write!(hex, "{b:02x}");
            hex
        })
    }
}

/// Ce qu'il faudra pour écrire l'instantané.
#[cfg_attr(
    not(test),
    expect(dead_code, reason = "lu par la création d'instantané")
)]
pub(super) struct PendingAnalysis {
    /// Document sérialisé, sans `analysisId`.
    pub(super) document: Bytes,
    /// Dépôts à revérifier à la consultation.
    pub(super) repositories: Vec<PublicRepository>,
    /// Fin de l'analyse : la durée dans la réserve part de là.
    analyzed_at: Instant,
}

/// Une analyse partageable, assez pour la remettre dans la réserve après une éviction.
#[derive(Clone)]
pub(super) struct Ticket {
    pub(super) id: AnalysisId,
    pending: Arc<PendingAnalysis>,
    weight: u32,
}

impl Ticket {
    /// Octets retenus : document et dépôts.
    pub(super) fn weight(&self) -> u32 {
        self.weight
    }
}

/// Durée comptée depuis la fin de l'analyse : une remise dans la réserve ne la prolonge pas.
struct SinceAnalysis(Duration);

impl Expiry<AnalysisId, Ticket> for SinceAnalysis {
    fn expire_after_create(
        &self,
        _id: &AnalysisId,
        ticket: &Ticket,
        created_at: Instant,
    ) -> Option<Duration> {
        let age = created_at.saturating_duration_since(ticket.pending.analyzed_at);
        Some(self.0.saturating_sub(age))
    }
}

pub(super) struct Reserve {
    entries: Cache<AnalysisId, Ticket>,
}

impl Reserve {
    pub(super) fn new(capacity: u64, ttl: Duration) -> Self {
        Self {
            entries: Cache::builder()
                .max_capacity(capacity)
                .weigher(|_, ticket: &Ticket| ticket.weight)
                // LRU : avec la politique par défaut, une analyse pourrait ne pas être
                // retenue quand la réserve est pleine, et son `analysisId` naître mort.
                .eviction_policy(EvictionPolicy::lru())
                .expire_after(SinceAnalysis(ttl))
                .build(),
        }
    }

    /// Garde une analyse qui vient de se terminer. `None` : elle n'est pas partageable
    /// (document trop gros, ou pas d'aléa pour son identifiant).
    pub(super) fn admit(
        &self,
        document: &Bytes,
        repositories: Vec<PublicRepository>,
    ) -> Option<Ticket> {
        if document.len() > MAX_DOCUMENT_BYTES {
            return None;
        }
        let id = AnalysisId::random()
            .inspect_err(|error| eprintln!("cannot draw an analysis id: {error}"))
            .ok()?;
        let retained = repositories.iter().fold(document.len(), |total, r| {
            total + size_of::<PublicRepository>() + r.name.owner().len() + r.name.repo().len()
        });
        let ticket = Ticket {
            id,
            pending: Arc::new(PendingAnalysis {
                document: document.clone(),
                repositories,
                analyzed_at: Instant::now(),
            }),
            weight: u32::try_from(retained).unwrap_or(u32::MAX),
        };
        self.keep(&ticket);
        Some(ticket)
    }

    /// Remet l'analyse si elle a été évincée, et la marque comme récemment utilisée.
    pub(super) fn keep(&self, ticket: &Ticket) {
        self.entries
            .entry(ticket.id)
            .or_insert_with(|| ticket.clone());
    }

    #[cfg_attr(
        not(test),
        expect(dead_code, reason = "lu par la création d'instantané")
    )]
    pub(super) fn get(&self, id: AnalysisId) -> Option<Arc<PendingAnalysis>> {
        self.entries.get(&id).map(|ticket| ticket.pending)
    }

    /// Réservé aux tests : simule une éviction.
    #[cfg(test)]
    pub(super) fn forget(&self, id: AnalysisId) {
        self.entries.invalidate(&id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::github::RepoName;

    const HOUR: Duration = Duration::from_secs(3600);

    fn document(len: usize) -> Bytes {
        Bytes::from(vec![b' '; len])
    }

    fn repositories() -> Vec<PublicRepository> {
        vec![PublicRepository {
            name: RepoName::new("example-org", "example-repo").unwrap(),
            id: 7,
        }]
    }

    #[test]
    fn ids_are_32_lowercase_hex_digits_and_differ() {
        let reserve = Reserve::new(RESERVE_BYTES, HOUR);
        let a = reserve.admit(&document(2), Vec::new()).unwrap().id;
        let b = reserve.admit(&document(2), Vec::new()).unwrap().id;
        assert_ne!(a, b);
        for hex in [a.to_hex(), b.to_hex()] {
            assert_eq!(hex.len(), 32);
            assert!(
                hex.bytes()
                    .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
            );
        }
        assert_eq!(AnalysisId([0x0a; 16]).to_hex(), "0a".repeat(16));
    }

    #[test]
    fn keeps_the_document_and_the_public_repositories() {
        let reserve = Reserve::new(RESERVE_BYTES, HOUR);
        let ticket = reserve
            .admit(&Bytes::from_static(b"{}"), repositories())
            .unwrap();
        let pending = reserve.get(ticket.id).unwrap();
        assert_eq!(pending.document, "{}");
        assert_eq!(pending.repositories, repositories());
        assert!(ticket.weight() > 2 + "example-orgexample-repo".len() as u32);
    }

    #[test]
    fn a_document_above_two_mebibytes_is_not_shareable() {
        let reserve = Reserve::new(RESERVE_BYTES, HOUR);
        assert!(
            reserve
                .admit(&document(2 * 1024 * 1024), Vec::new())
                .is_some()
        );
        assert!(
            reserve
                .admit(&document(2 * 1024 * 1024 + 1), Vec::new())
                .is_none()
        );
    }

    #[test]
    fn the_least_recently_used_analysis_is_evicted_first() {
        let reserve = Reserve::new(250, HOUR);
        let admit = || reserve.admit(&document(100), Vec::new()).unwrap();
        let first = admit();
        let second = admit();
        reserve.entries.run_pending_tasks();
        assert!(reserve.get(first.id).is_some());
        let third = admit();
        reserve.entries.run_pending_tasks();
        assert!(reserve.get(second.id).is_none());
        assert!(reserve.get(first.id).is_some());
        assert!(reserve.get(third.id).is_some());

        reserve.keep(&second);
        reserve.entries.run_pending_tasks();
        assert!(reserve.get(second.id).is_some(), "remise après éviction");
    }

    #[test]
    fn expiry_counts_from_the_analysis_even_after_being_put_back() {
        let reserve = Reserve::new(RESERVE_BYTES, Duration::from_millis(300));
        let ticket = reserve.admit(&document(2), Vec::new()).unwrap();
        std::thread::sleep(Duration::from_millis(200));
        reserve.forget(ticket.id);
        reserve.keep(&ticket);
        assert!(reserve.get(ticket.id).is_some());
        std::thread::sleep(Duration::from_millis(200));
        assert!(reserve.get(ticket.id).is_none());
        reserve.keep(&ticket);
        assert!(reserve.get(ticket.id).is_none(), "trop ancienne");
    }
}
