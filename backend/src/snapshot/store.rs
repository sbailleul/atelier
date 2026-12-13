//! Un fichier JSON par instantané, `<dossier>/<id>.json`, jamais réécrit. Écriture atomique
//! (fichier temporaire, `sync_all`, renommage), index en mémoire reconstruit au démarrage.
//!
//! Profil mémoire : allocation-conscious. L'index tient une ligne par instantané ; un
//! instantané lu est entièrement en mémoire (au plus [`MAX_FILE_BYTES`]).
//!
//! Les appels sont synchrones et bloquants (disque, verrou) : l'appelant asynchrone les passe
//! par `spawn_blocking`.

use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use time::{Duration, OffsetDateTime};

use super::error::{CorruptReason, Full, StoreError};
use super::id::SnapshotId;
use crate::github::{PublicRepository, RepoName};

/// Version de l'enveloppe écrite par ce code. L'enveloppe est distincte du document : celui-ci
/// a sa propre `schemaVersion`.
pub const FORMAT_VERSION: u32 = 1;
/// Conservation, fixe depuis la création : consulter ou repartager ne la repousse pas.
pub const RETENTION: Duration = Duration::days(90);
/// Document JSON le plus gros qu'un instantané accepte ; au-delà, le résultat n'est pas
/// partageable.
pub const MAX_DOCUMENT_BYTES: usize = 2 * 1024 * 1024;
/// Nombre maximal d'instantanés.
pub const MAX_SNAPSHOTS: usize = 10_000;
/// Volume total par défaut (`SNAPSHOT_MAX_TOTAL_MIB`).
pub const DEFAULT_MAX_TOTAL_MIB: u64 = 1024;
/// Un fichier plus gros que le document maximal plus son enveloppe (dépôts, dates) est refusé
/// à la lecture, sans être chargé : le dossier n'est pas une entrée de confiance.
pub(super) const MAX_FILE_BYTES: u64 = MAX_DOCUMENT_BYTES as u64 + 256 * 1024;

const FILE_SUFFIX: &str = ".json";
const TEMP_SUFFIX: &str = ".tmp";

/// Lit l'heure ; remplacée dans les tests.
pub type Clock = Arc<dyn Fn() -> OffsetDateTime + Send + Sync>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    pub max_total_bytes: u64,
    pub max_snapshots: usize,
}

impl Limits {
    /// Plafond de volume en Mio (`SNAPSHOT_MAX_TOTAL_MIB`), nombre d'instantanés par défaut.
    #[must_use]
    pub fn with_total_mib(mib: u64) -> Self {
        Self {
            max_total_bytes: mib.saturating_mul(1024 * 1024),
            max_snapshots: MAX_SNAPSHOTS,
        }
    }
}

impl Default for Limits {
    fn default() -> Self {
        Self::with_total_mib(DEFAULT_MAX_TOTAL_MIB)
    }
}

/// Ce que l'appelant apprend d'une création.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Created {
    pub id: SnapshotId,
    pub created_at: OffsetDateTime,
    pub expires_at: OffsetDateTime,
}

/// Un instantané relu.
#[derive(Debug)]
pub struct Snapshot {
    pub created_at: OffsetDateTime,
    pub expires_at: OffsetDateTime,
    /// Dépôts constatés publics à l'analyse. Interne : l'API ne les renvoie pas.
    pub repositories: Vec<PublicRepository>,
    /// Le document tel qu'écrit, sans repasser par les types du domaine.
    pub graph: Box<RawValue>,
}

/// Occupation du dossier.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Usage {
    pub snapshots: usize,
    pub bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Written<'a> {
    format_version: u32,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    expires_at: OffsetDateTime,
    repositories: Vec<StoredRepository>,
    graph: &'a RawValue,
}

#[derive(Serialize, Deserialize)]
struct StoredRepository {
    name: String,
    id: u64,
}

/// Premier passage : la version, avant tout le reste. Un format futur peut avoir d'autres champs.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Version {
    format_version: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    #[serde(with = "time::serde::rfc3339")]
    expires_at: OffsetDateTime,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored {
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    expires_at: OffsetDateTime,
    repositories: Vec<StoredRepository>,
    graph: Box<RawValue>,
}

struct Entry {
    size: u64,
    expires_at: OffsetDateTime,
    /// Le fichier n'est pas lisible (illisible, trop gros, format inconnu) : son échéance est
    /// estimée à la date de modification du fichier plus [`RETENTION`], pour que ce qui
    /// ne se relira jamais ne remplisse pas le volume indéfiniment.
    estimated: bool,
}

#[derive(Default)]
struct State {
    entries: HashMap<SnapshotId, Entry>,
    bytes: u64,
}

impl State {
    /// Fichiers dont l'échéance est estimée.
    fn estimated(&self) -> usize {
        self.entries.values().filter(|e| e.estimated).count()
    }

    fn insert(&mut self, id: SnapshotId, entry: Entry) {
        self.bytes = self.bytes.saturating_add(entry.size);
        if let Some(old) = self.entries.insert(id, entry) {
            self.bytes = self.bytes.saturating_sub(old.size);
        }
    }

    fn forget(&mut self, id: SnapshotId) {
        if let Some(old) = self.entries.remove(&id) {
            self.bytes = self.bytes.saturating_sub(old.size);
        }
    }
}

pub struct Store {
    dir: PathBuf,
    limits: Limits,
    clock: Clock,
    /// Les écritures et la purge passent par ce seul verrou. Il est tenu pendant les accès au
    /// disque de ces deux opérations ; une lecture le prend le temps de consulter l'index.
    state: Mutex<State>,
}

impl Store {
    /// Ouvre le dossier, reconstruit l'index puis purge ce qui est échu.
    ///
    /// # Errors
    /// Dossier absent ou inutilisable (lecture ou écriture impossible) : le démarrage échoue.
    pub fn open(dir: impl Into<PathBuf>, limits: Limits) -> Result<Self, StoreError> {
        Self::open_with_clock(dir, limits, Arc::new(OffsetDateTime::now_utc))
    }

    /// Comme [`Store::open`], avec une horloge fournie (tests).
    ///
    /// # Errors
    /// Voir [`Store::open`].
    pub fn open_with_clock(
        dir: impl Into<PathBuf>,
        limits: Limits,
        clock: Clock,
    ) -> Result<Self, StoreError> {
        let dir = dir.into();
        if !fs::metadata(&dir)?.is_dir() {
            return Err(StoreError::Io(io::Error::new(
                io::ErrorKind::NotADirectory,
                "snapshot directory is not a directory",
            )));
        }
        let state = scan(&dir, clock())?;
        report_estimated(state.estimated());
        let store = Self {
            dir,
            limits,
            clock,
            state: Mutex::new(state),
        };
        // Le dossier doit accepter une écriture : mieux vaut échouer au démarrage.
        let probe = store.dir.join(format!("probe{TEMP_SUFFIX}"));
        File::create(&probe)?;
        fs::remove_file(&probe)?;
        store.purge();
        Ok(store)
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        // L'index reste cohérent d'une opération à l'autre : un verrou empoisonné se reprend.
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn now(&self) -> OffsetDateTime {
        (self.clock)()
    }

    /// Plafonds de volume et de nombre.
    #[must_use]
    pub fn limits(&self) -> Limits {
        self.limits
    }

    #[must_use]
    pub fn usage(&self) -> Usage {
        let state = self.lock();
        Usage {
            snapshots: state.entries.len(),
            bytes: state.bytes,
        }
    }

    /// Écrit un instantané. `document` est le JSON produit par le serveur, conservé tel quel ;
    /// `repositories` les dépôts constatés publics.
    ///
    /// # Errors
    /// [`StoreError::TooLarge`] et [`StoreError::InvalidDocument`] avant toute écriture ;
    /// [`StoreError::Full`] quand le volume ou le nombre maximal serait dépassé (rien n'est
    /// évincé) ; erreur d'entrée-sortie. Un échec ne laisse aucun fichier.
    pub fn create(
        &self,
        document: &[u8],
        repositories: &[PublicRepository],
    ) -> Result<Created, StoreError> {
        if document.len() > MAX_DOCUMENT_BYTES {
            return Err(StoreError::TooLarge);
        }
        let graph: &RawValue =
            serde_json::from_slice(document).map_err(StoreError::InvalidDocument)?;
        // Les secondes suffisent, et le fichier en est plus lisible.
        let created_at = self
            .now()
            .to_offset(time::UtcOffset::UTC)
            .replace_nanosecond(0)
            .unwrap_or_else(|_| self.now());
        let expires_at = created_at + RETENTION;
        let bytes = serde_json::to_vec(&Written {
            format_version: FORMAT_VERSION,
            created_at,
            expires_at,
            repositories: repositories
                .iter()
                .map(|r| StoredRepository {
                    name: r.name.full(),
                    id: r.id,
                })
                .collect(),
            graph,
        })
        .map_err(StoreError::InvalidDocument)?;
        let size = bytes.len() as u64;

        let mut state = self.lock();
        if state.entries.len() >= self.limits.max_snapshots {
            return Err(StoreError::Full(Full::Count));
        }
        if state.bytes.saturating_add(size) > self.limits.max_total_bytes {
            return Err(StoreError::Full(Full::Volume));
        }
        let id = loop {
            let id = SnapshotId::random().map_err(StoreError::Random)?;
            // 128 bits : une collision n'arrive pas, mais un instantané n'est jamais réécrit.
            if !state.entries.contains_key(&id) && !self.path(id).exists() {
                break id;
            }
        };
        write_atomically(&self.dir, id, &bytes)?;
        state.insert(
            id,
            Entry {
                size,
                expires_at,
                estimated: false,
            },
        );
        Ok(Created {
            id,
            created_at,
            expires_at,
        })
    }

    /// Vrai si l'instantané existe encore : connu de l'index, non échu, fichier présent. Ne lit
    /// pas le fichier et ne le supprime pas.
    #[must_use]
    pub fn contains(&self, id: SnapshotId) -> bool {
        let live = self
            .lock()
            .entries
            .get(&id)
            .is_some_and(|entry| entry.expires_at > self.now());
        live && self.path(id).is_file()
    }

    /// Relit un instantané. `None` : inconnu, expiré (le fichier est alors supprimé) ou retiré
    /// depuis le démarrage. Un identifiant inconnu ne touche pas le disque.
    ///
    /// # Errors
    /// Fichier illisible, trop gros ou d'un `formatVersion` inconnu : il est laissé en place.
    pub fn read(&self, id: SnapshotId) -> Result<Option<Snapshot>, StoreError> {
        {
            let mut state = self.lock();
            let Some(entry) = state.entries.get(&id) else {
                return Ok(None);
            };
            if entry.expires_at <= self.now() {
                self.delete(&mut state, id);
                return Ok(None);
            }
        }
        // Le renommage est atomique : lire sans le verrou voit un fichier entier ou rien.
        let Some(bytes) = read_bounded(&self.path(id))? else {
            // Retiré par l'exploitant depuis le démarrage.
            self.lock().forget(id);
            return Ok(None);
        };
        let stored = decode(&bytes)?;
        if stored.expires_at <= self.now() {
            self.delete(&mut self.lock(), id);
            return Ok(None);
        }
        Ok(Some(stored))
    }

    /// Supprime ce qui est échu, oublie les fichiers retirés à la main et supprime les
    /// fichiers temporaires abandonnés. À lancer au démarrage (fait par `open`) puis toutes
    /// les heures. Rend le nombre d'instantanés oubliés.
    pub fn purge(&self) -> usize {
        let mut state = self.lock();
        let now = self.now();
        let mut gone = Vec::new();
        for (&id, entry) in &state.entries {
            let expired = entry.expires_at <= now;
            let removed_by_hand = matches!(
                fs::metadata(self.path(id)),
                Err(error) if error.kind() == io::ErrorKind::NotFound
            );
            if expired || removed_by_hand {
                gone.push(id);
            }
        }
        let forgotten = gone
            .into_iter()
            .filter(|&id| self.delete(&mut state, id))
            .count();
        remove_temporary_files(&self.dir);
        report_estimated(state.estimated());
        forgotten
    }

    fn path(&self, id: SnapshotId) -> PathBuf {
        self.dir.join(format!("{}{FILE_SUFFIX}", id.to_hex()))
    }

    /// Supprime le fichier puis l'oublie. Si la suppression échoue, l'entrée reste : la
    /// prochaine purge réessaie, et le volume reste exact.
    fn delete(&self, state: &mut State, id: SnapshotId) -> bool {
        match fs::remove_file(self.path(id)) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => {
                // Ni l'identifiant ni le chemin ne sont journalisés.
                eprintln!("cannot delete a snapshot file: {error}");
                return false;
            }
        }
        state.forget(id);
        true
    }
}

/// Lit un fichier d'au plus [`MAX_FILE_BYTES`]. `None` : il n'existe pas.
pub(super) fn read_bounded(path: &Path) -> Result<Option<Vec<u8>>, StoreError> {
    let file = match File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    let mut bytes = Vec::new();
    file.take(MAX_FILE_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err(StoreError::Corrupt(CorruptReason::TooBig));
    }
    Ok(Some(bytes))
}

fn decode(bytes: &[u8]) -> Result<Snapshot, StoreError> {
    let version: Version =
        serde_json::from_slice(bytes).map_err(|e| StoreError::Corrupt(CorruptReason::Json(e)))?;
    if version.format_version != FORMAT_VERSION {
        return Err(StoreError::UnsupportedFormat(version.format_version));
    }
    let stored: Stored =
        serde_json::from_slice(bytes).map_err(|e| StoreError::Corrupt(CorruptReason::Json(e)))?;
    let repositories = stored
        .repositories
        .into_iter()
        .map(|r| RepoName::parse(&r.name).map(|name| PublicRepository { name, id: r.id }))
        .collect::<Option<Vec<_>>>()
        .ok_or(StoreError::Corrupt(CorruptReason::Repository))?;
    Ok(Snapshot {
        created_at: stored.created_at,
        expires_at: stored.expires_at,
        repositories,
        graph: stored.graph,
    })
}

/// Nom `<32 hex>.json` : tout autre fichier du dossier est ignoré.
pub(super) fn id_of_file_name(name: &str) -> Option<SnapshotId> {
    SnapshotId::parse(name.strip_suffix(FILE_SUFFIX)?)
}

/// Journalise le nombre de fichiers illisibles, sans identifiant : l'exploitant les repère
/// lui-même (voir `admin`).
fn report_estimated(count: usize) {
    if count > 0 {
        eprintln!(
            "{count} snapshot file(s) cannot be read; they expire 90 days after their last modification"
        );
    }
}

/// Construit l'index : taille du fichier, échéance lue dans l'enveloppe. Un fichier qui ne se
/// lit pas reçoit l'échéance estimée de sa date de modification plus [`RETENTION`] (`now` à
/// défaut de date).
fn scan(dir: &Path, now: OffsetDateTime) -> Result<State, StoreError> {
    let mut state = State::default();
    for item in fs::read_dir(dir)? {
        let item = item?;
        // `file_type` ne suit pas les liens symboliques.
        if !item.file_type()?.is_file() {
            continue;
        }
        let Some(id) = item.file_name().to_str().and_then(id_of_file_name) else {
            continue;
        };
        let metadata = item.metadata()?;
        let (expires_at, estimated) = match read_expiry(&item.path()) {
            Some(at) => (at, false),
            None => {
                let modified = metadata.modified().map_or(now, OffsetDateTime::from);
                (modified + RETENTION, true)
            }
        };
        state.insert(
            id,
            Entry {
                size: metadata.len(),
                expires_at,
                estimated,
            },
        );
    }
    Ok(state)
}

fn read_expiry(path: &Path) -> Option<OffsetDateTime> {
    let bytes = read_bounded(path).ok()??;
    let version: Version = serde_json::from_slice(&bytes).ok()?;
    if version.format_version != FORMAT_VERSION {
        return None;
    }
    serde_json::from_slice::<Header>(&bytes)
        .ok()
        .map(|h| h.expires_at)
}

fn write_atomically(dir: &Path, id: SnapshotId, bytes: &[u8]) -> Result<(), StoreError> {
    let hex = id.to_hex();
    let temporary = dir.join(format!("{hex}{TEMP_SUFFIX}"));
    let target = dir.join(format!("{hex}{FILE_SUFFIX}"));
    let written = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&temporary)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, &target)
    })();
    if let Err(error) = written {
        // Un échec ne laisse pas de fichier ; si le nettoyage échoue aussi, la purge le fera.
        let _ = fs::remove_file(&temporary);
        return Err(error.into());
    }
    // Rendre le renommage durable. Le fichier est déjà en place : un échec ici ne l'annule pas.
    if let Err(error) = File::open(dir).and_then(|d| d.sync_all()) {
        eprintln!("cannot sync the snapshot directory: {error}");
    }
    Ok(())
}

fn remove_temporary_files(dir: &Path) {
    let Ok(items) = fs::read_dir(dir) else { return };
    for item in items.flatten() {
        let is_temporary = item
            .file_name()
            .to_str()
            .is_some_and(|name| name.ends_with(TEMP_SUFFIX));
        if is_temporary
            && item.file_type().is_ok_and(|t| t.is_file())
            && let Err(error) = fs::remove_file(item.path())
        {
            eprintln!("cannot delete a temporary snapshot file: {error}");
        }
    }
}
