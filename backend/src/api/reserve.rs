//! Analyses en attente de partage
//! ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md)) : le serveur garde le
//! document qu'il a produit, le client ne le fournit jamais. En mémoire, perdue au redémarrage.
//!
//! L'`analysisId` permet de publier un résultat : il n'est jamais journalisé.

use std::fmt;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::Bytes;
use moka::Expiry;
use moka::policy::EvictionPolicy;
use moka::sync::Cache;
use tokio::sync::Mutex;
use utoipa::ToSchema;

use crate::github::PublicRepository;
use crate::snapshot::{Created, MAX_DOCUMENT_BYTES, hex_of, parse_hex};

/// Taille de la réserve.
pub(super) const RESERVE_BYTES: u64 = 64 * 1024 * 1024;
/// Coût fixe d'une entrée, en plus du document et des dépôts : clé, métadonnées, comptes de
/// références, structures internes de `moka` et fragmentation. Mesuré (veille 2026-12) : avec 256
/// octets, une réserve de documents de 1,2 Kio occupait 1,8 fois sa borne ; avec 1 536, 1,08.
const ENTRY_OVERHEAD: usize = 1536;

/// Lit l'heure ; remplacée dans les tests.
type Clock = Arc<dyn Fn() -> Instant + Send + Sync>;

/// Document sérialisé, partagé par référence : le garder, le mettre en cache et le servir
/// ne le recopient pas. Le tampon est réduit à sa taille avant d'être gardé : `to_vec` double
/// sa capacité au fil de l'écriture et en laisserait jusqu'à la moitié inutilisée.
#[derive(Clone)]
pub(super) struct Document {
    bytes: Bytes,
    /// Capacité réellement réservée par le tampon, après réduction.
    retained: usize,
}

impl Document {
    pub(super) fn new(mut buffer: Vec<u8>) -> Self {
        buffer.shrink_to_fit();
        let retained = buffer.capacity();
        // `Bytes::from(Vec)` reprend l'allocation sans la copier.
        Self {
            bytes: Bytes::from(buffer),
            retained,
        }
    }

    pub(super) fn bytes(&self) -> &Bytes {
        &self.bytes
    }

    /// Octets retenus en mémoire, capacité comprise.
    pub(super) fn retained(&self) -> usize {
        self.retained
    }
}

// Tirés du générateur du système, écrits en hexadécimal minuscule.
/// 128 bits aléatoires en hexadécimal
#[derive(Clone, Copy, PartialEq, Eq, Hash, ToSchema)]
#[schema(as = OpaqueId, value_type = String, pattern = "^[0-9a-f]{32}$")]
pub(super) struct AnalysisId([u8; 16]);

// Masqué : un futur `{:?}` ne doit pas journaliser l'identifiant, qui vaut accès.
impl fmt::Debug for AnalysisId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("AnalysisId(..)")
    }
}

impl AnalysisId {
    /// Lit exactement `^[0-9a-f]{32}$`.
    pub(super) fn parse(text: &str) -> Option<Self> {
        parse_hex(text).map(Self)
    }

    /// Réservé aux tests : relit l'identifiant d'une réponse.
    #[cfg(test)]
    pub(super) fn from_hex(hex: &str) -> Self {
        Self::parse(hex).unwrap()
    }

    fn random() -> Result<Self, getrandom::Error> {
        let mut bytes = [0; 16];
        getrandom::fill(&mut bytes)?;
        Ok(Self(bytes))
    }

    pub(super) fn to_hex(self) -> String {
        hex_of(&self.0)
    }
}

/// Ce qu'il faut pour écrire l'instantané.
pub(super) struct PendingAnalysis {
    /// Document sérialisé, sans `analysisId`.
    pub(super) document: Bytes,
    /// Dépôts à revérifier à la consultation : nom canonique et identifiant numérique.
    pub(super) repositories: Vec<PublicRepository>,
    /// Fin de l'analyse : la durée dans la réserve part de là.
    analyzed_at: Instant,
    /// Le lien déjà créé pour cette analyse (« une analyse, un lien »). Le verrou sérialise les
    /// créations de la même analyse, pas celles des autres ; il se tient pendant l'écriture.
    pub(super) linked: Arc<Mutex<Option<Created>>>,
}

/// Une analyse partageable, assez pour la remettre dans la réserve après une éviction.
#[derive(Clone)]
pub(super) struct Ticket {
    pub(super) id: AnalysisId,
    pending: Arc<PendingAnalysis>,
    weight: u32,
}

impl Ticket {
    /// Octets retenus : document (capacité réelle), dépôts et coût fixe de l'entrée.
    pub(super) fn weight(&self) -> u32 {
        self.weight
    }
}

/// Durée comptée depuis la fin de l'analyse : une remise dans la réserve ne la prolonge pas.
struct SinceAnalysis {
    ttl: Duration,
    clock: Clock,
}

impl Expiry<AnalysisId, Ticket> for SinceAnalysis {
    fn expire_after_create(
        &self,
        _id: &AnalysisId,
        ticket: &Ticket,
        _created_at: Instant,
    ) -> Option<Duration> {
        let age = (self.clock)().saturating_duration_since(ticket.pending.analyzed_at);
        Some(self.ttl.saturating_sub(age))
    }
}

pub(super) struct Reserve {
    entries: Cache<AnalysisId, Ticket>,
    ttl: Duration,
    clock: Clock,
}

impl Reserve {
    pub(super) fn new(capacity: u64, ttl: Duration) -> Self {
        Self::with_clock(capacity, ttl, Arc::new(Instant::now))
    }

    /// `moka` libère les entrées avec l'horloge du système ; l'échéance, elle, est jugée à
    /// chaque lecture avec `clock`, ce qui permet de la tester sans attendre.
    fn with_clock(capacity: u64, ttl: Duration, clock: Clock) -> Self {
        Self {
            entries: Cache::builder()
                .max_capacity(capacity)
                .weigher(|_, ticket: &Ticket| ticket.weight)
                // LRU : avec la politique par défaut, une analyse pourrait ne pas être
                // retenue quand la réserve est pleine, et son `analysisId` naître mort.
                .eviction_policy(EvictionPolicy::lru())
                .expire_after(SinceAnalysis {
                    ttl,
                    clock: Arc::clone(&clock),
                })
                .build(),
            ttl,
            clock,
        }
    }

    fn expired(&self, pending: &PendingAnalysis) -> bool {
        (self.clock)().saturating_duration_since(pending.analyzed_at) >= self.ttl
    }

    /// Garde une analyse qui vient de se terminer. `None` : elle n'est pas partageable
    /// (document trop gros, ou pas d'aléa pour son identifiant).
    pub(super) fn admit(
        &self,
        document: &Document,
        mut repositories: Vec<PublicRepository>,
    ) -> Option<Ticket> {
        if document.bytes.len() > MAX_DOCUMENT_BYTES {
            return None;
        }
        let id = AnalysisId::random()
            .inspect_err(|error| eprintln!("cannot draw an analysis id: {error}"))
            .ok()?;
        repositories.shrink_to_fit();
        let retained = repositories.iter().fold(
            document.retained + ENTRY_OVERHEAD + size_of::<PendingAnalysis>(),
            |total, r| {
                total + size_of::<PublicRepository>() + r.name.owner().len() + r.name.repo().len()
            },
        );
        let ticket = Ticket {
            id,
            pending: Arc::new(PendingAnalysis {
                document: document.bytes.clone(),
                repositories,
                analyzed_at: (self.clock)(),
                linked: Arc::new(Mutex::new(None)),
            }),
            weight: u32::try_from(retained).unwrap_or(u32::MAX),
        };
        self.keep(&ticket);
        Some(ticket)
    }

    /// Remet l'analyse si elle a été évincée, et la marque comme récemment utilisée.
    /// Une analyse plus vieille que la durée de la réserve n'y revient pas.
    pub(super) fn keep(&self, ticket: &Ticket) {
        if self.expired(&ticket.pending) {
            return;
        }
        self.entries
            .entry(ticket.id)
            .or_insert_with(|| ticket.clone());
    }

    /// L'analyse en attente, si elle y est encore et n'est pas échue.
    pub(super) fn get(&self, id: AnalysisId) -> Option<Arc<PendingAnalysis>> {
        let pending = self.entries.get(&id)?.pending;
        (!self.expired(&pending)).then_some(pending)
    }

    /// Réservé aux tests : simule une éviction.
    #[cfg(test)]
    pub(super) fn forget(&self, id: AnalysisId) {
        self.entries.invalidate(&id);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::github::RepoName;

    const HOUR: Duration = Duration::from_secs(3600);

    fn document(len: usize) -> Document {
        Document::new(vec![b' '; len])
    }

    fn repositories() -> Vec<PublicRepository> {
        vec![PublicRepository {
            name: RepoName::new("example-org", "example-repo").unwrap(),
            id: 7,
        }]
    }

    /// Horloge réglée à la main, et la fonction qui la fait avancer.
    fn manual_clock() -> (Clock, impl Fn(Duration)) {
        let start = Instant::now();
        let elapsed = Arc::new(Mutex::new(Duration::ZERO));
        let reader = Arc::clone(&elapsed);
        let clock: Clock = Arc::new(move || start + *reader.lock().unwrap());
        (clock, move |by| *elapsed.lock().unwrap() += by)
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
    fn debug_never_shows_the_id() {
        let id = AnalysisId([0xab; 16]);
        assert_eq!(format!("{id:?}"), "AnalysisId(..)");
        assert_eq!(format!("{id:#?}"), "AnalysisId(..)");
        assert!(!format!("{:?}", Some(id)).contains("abab"));
    }

    #[test]
    fn keeps_the_document_and_the_public_repositories() {
        let reserve = Reserve::new(RESERVE_BYTES, HOUR);
        let ticket = reserve
            .admit(&Document::new(b"{}".to_vec()), repositories())
            .unwrap();
        let pending = reserve.get(ticket.id).unwrap();
        assert_eq!(pending.document, "{}");
        assert_eq!(pending.repositories, repositories());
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
    fn the_buffer_is_shrunk_and_the_weight_counts_the_real_capacity() {
        let mut buffer = Vec::with_capacity(100_000);
        buffer.extend_from_slice(b"{}");
        let shrunk = Document::new(buffer);
        assert!(shrunk.retained() < 1_000, "{}", shrunk.retained());
        assert!(shrunk.retained() >= shrunk.bytes().len());

        let reserve = Reserve::new(RESERVE_BYTES, HOUR);
        let weight = reserve
            .admit(&document(1_000), Vec::new())
            .unwrap()
            .weight() as usize;
        assert!(weight >= document(1_000).retained() + ENTRY_OVERHEAD);
        let with_repositories = reserve
            .admit(&document(1_000), repositories())
            .unwrap()
            .weight() as usize;
        assert!(with_repositories >= weight + "example-orgexample-repo".len());
    }

    #[test]
    fn the_fixed_cost_of_an_entry_is_counted() {
        let reserve = Reserve::new(RESERVE_BYTES, HOUR);
        let weight = reserve.admit(&document(0), Vec::new()).unwrap().weight();
        assert!(weight as usize >= ENTRY_OVERHEAD);
    }

    /// Poids d'une analyse de `len` octets sans dépôt.
    fn unit(len: usize) -> u64 {
        let reserve = Reserve::new(RESERVE_BYTES, HOUR);
        u64::from(reserve.admit(&document(len), Vec::new()).unwrap().weight())
    }

    #[test]
    fn the_least_recently_used_analysis_is_evicted_first() {
        let unit = unit(100);
        let reserve = Reserve::new(unit * 5 / 2, HOUR);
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
    fn keeping_an_analysis_that_is_present_makes_it_the_most_recent() {
        let unit = unit(100);
        let reserve = Reserve::new(unit * 5 / 2, HOUR);
        let admit = || reserve.admit(&document(100), Vec::new()).unwrap();
        // `contains_key` ne change pas l'ordre d'usage, contrairement à `get`.
        let present = |ticket: &Ticket| reserve.entries.contains_key(&ticket.id);
        let oldest = admit();
        let newer = admit();
        reserve.entries.run_pending_tasks();
        assert!(present(&oldest) && present(&newer));

        reserve.keep(&oldest);
        reserve.entries.run_pending_tasks();
        let latest = admit();
        reserve.entries.run_pending_tasks();
        assert!(present(&oldest), "rafraîchie par `keep`");
        assert!(!present(&newer), "devenue la moins récente");
        assert!(present(&latest));
    }

    #[test]
    fn expiry_counts_from_the_analysis_even_after_being_put_back() {
        let (clock, advance) = manual_clock();
        let reserve = Reserve::with_clock(RESERVE_BYTES, HOUR, clock);
        let ticket = reserve.admit(&document(2), Vec::new()).unwrap();

        advance(Duration::from_secs(40 * 60));
        reserve.forget(ticket.id);
        reserve.keep(&ticket);
        assert!(reserve.get(ticket.id).is_some(), "remise avant l'échéance");

        advance(HOUR - Duration::from_secs(40 * 60) - Duration::from_nanos(1));
        assert!(reserve.get(ticket.id).is_some(), "une nanoseconde avant");
        advance(Duration::from_nanos(1));
        assert!(
            reserve.get(ticket.id).is_none(),
            "une heure après l'analyse"
        );

        reserve.keep(&ticket);
        assert!(
            reserve.get(ticket.id).is_none(),
            "trop ancienne pour revenir"
        );
    }

    // Mesures de la veille (docs/veille/2026-12.md) : elles lisent la mémoire résidente du
    // processus, chacune dans le sien. À lancer avec
    // `cargo test --lib -- --ignored --exact --nocapture api::reserve::tests::<nom>`.

    /// Une ligne de `/proc/self/status`, en Kio.
    fn status_kib(field: &str) -> u64 {
        let status = std::fs::read_to_string("/proc/self/status").unwrap();
        let line = status.lines().find(|l| l.starts_with(field)).unwrap();
        line.split_whitespace().nth(1).unwrap().parse().unwrap()
    }

    /// Un document produit comme celui d'une réponse : `to_vec` d'une valeur JSON.
    fn serialized(items: usize, salt: usize) -> Vec<u8> {
        let value = serde_json::Value::Array(
            (0..items)
                .map(|i| serde_json::Value::String(format!("job-{salt:06}-{i:08}-workflow")))
                .collect(),
        );
        serde_json::to_vec(&value).unwrap()
    }

    /// Admet des documents jusqu'à en avoir présenté `times` fois la taille de la réserve
    /// (au-delà de 1, la réserve évince), puis relève ce que le processus occupe.
    fn fill(items: usize, shrink: bool, times: f64) {
        let resident = status_kib("VmRSS:");
        let reserve = Reserve::new(RESERVE_BYTES, HOUR);
        let (mut buffer_len, mut buffer_capacity, mut admitted, mut salt) = (0, 0, 0.0, 0);
        while admitted < times * RESERVE_BYTES as f64 {
            let buffer = serialized(items, salt);
            salt += 1;
            buffer_len = buffer.len();
            buffer_capacity = buffer.capacity();
            let document = if shrink {
                Document::new(buffer)
            } else {
                // Avant : le tampon tel quel, compté sur sa longueur.
                Document {
                    retained: buffer.len(),
                    bytes: Bytes::from(buffer),
                }
            };
            let ticket = reserve.admit(&document, repositories()).unwrap();
            admitted += f64::from(ticket.weight());
            reserve.entries.run_pending_tasks();
        }
        let entries = reserve.entries.entry_count();
        let weighted = reserve.entries.weighted_size();
        let mib = |bytes: u64| bytes as f64 / 1_048_576.0;
        let resident = (status_kib("VmRSS:") - resident) * 1024;
        println!(
            "shrink={shrink} times={times} document={buffer_len} B, to_vec buffer={buffer_capacity} B, \
             entries={entries}, counted={weighted} B ({:.1} MiB), \
             capacity of the buffers before shrinking={:.1} MiB, resident added={:.1} MiB, \
             resident per entry={} B",
            mib(weighted),
            mib(entries * buffer_capacity as u64),
            mib(resident),
            resident / entries,
        );
    }

    #[test]
    #[ignore = "mesure"]
    fn measure_large_documents_before() {
        fill(40_000, false, 2.0);
    }

    #[test]
    #[ignore = "mesure"]
    fn measure_large_documents_after() {
        fill(40_000, true, 2.0);
    }

    #[test]
    #[ignore = "mesure"]
    fn measure_small_documents() {
        fill(40, true, 2.0);
    }

    #[test]
    #[ignore = "mesure"]
    fn measure_small_documents_without_eviction() {
        fill(40, true, 0.9);
    }
}
