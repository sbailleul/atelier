//! Cache en mémoire partagé entre analyses, borné en octets (ADR 0004) : contenu d'un fichier
//! par (dépôt, SHA, chemin), immuable ; visibilité d'un dépôt et résolution d'une ref, 5 minutes.
//! Les échecs ne sont pas gardés, sauf l'absence d'un fichier à un commit donné.

use std::sync::Arc;
use std::time::Duration;

use moka::sync::Cache;

use crate::github::name::RepoName;
use crate::github::source::RepoInfo;

const MUTABLE_TTL: Duration = Duration::from_secs(5 * 60);
const FILES_BYTES: u64 = 64 * 1024 * 1024;
const REPOSITORIES_BYTES: u64 = 2 * 1024 * 1024;
const COMMITS_BYTES: u64 = 2 * 1024 * 1024;
/// Coût fixe d'une entrée (structures du cache), estimé et non mesuré.
const ENTRY_OVERHEAD: usize = 128;

type FileKey = (String, String, String);
type Content = Option<Arc<[u8]>>;

fn weight(bytes: usize) -> u32 {
    u32::try_from(bytes.saturating_add(ENTRY_OVERHEAD)).unwrap_or(u32::MAX)
}

/// GitHub ignore la casse de `owner/repo`.
fn key(repo: &RepoName) -> String {
    repo.full().to_ascii_lowercase()
}

pub(super) struct Caches {
    files: Cache<FileKey, Content>,
    repositories: Cache<String, RepoInfo>,
    commits: Cache<(String, String), Arc<str>>,
}

impl Caches {
    pub(super) fn new() -> Self {
        Self {
            files: Cache::builder()
                .max_capacity(FILES_BYTES)
                .weigher(|(repo, sha, path): &FileKey, content: &Content| {
                    let size = content.as_ref().map_or(0, |c| c.len());
                    weight(repo.len() + sha.len() + path.len() + size)
                })
                .build(),
            repositories: Cache::builder()
                .max_capacity(REPOSITORIES_BYTES)
                .weigher(|repo: &String, info: &RepoInfo| {
                    weight(repo.len() * 2 + info.default_branch.len())
                })
                .time_to_live(MUTABLE_TTL)
                .build(),
            commits: Cache::builder()
                .max_capacity(COMMITS_BYTES)
                .weigher(|(repo, git_ref): &(String, String), sha: &Arc<str>| {
                    weight(repo.len() + git_ref.len() + sha.len())
                })
                .time_to_live(MUTABLE_TTL)
                .build(),
        }
    }

    pub(super) fn repository(&self, repo: &RepoName) -> Option<RepoInfo> {
        self.repositories.get(&key(repo))
    }

    pub(super) fn insert_repository(&self, repo: &RepoName, info: &RepoInfo) {
        // Une réponse du cache n'a suivi aucune redirection.
        let info = RepoInfo {
            redirects: 0,
            ..info.clone()
        };
        self.repositories.insert(key(repo), info);
    }

    pub(super) fn commit(&self, repo: &RepoName, git_ref: &str) -> Option<String> {
        self.commits
            .get(&(key(repo), git_ref.to_owned()))
            .map(|sha| sha.to_string())
    }

    pub(super) fn insert_commit(&self, repo: &RepoName, git_ref: &str, sha: &str) {
        self.commits
            .insert((key(repo), git_ref.to_owned()), Arc::from(sha));
    }

    /// `Some(None)` : le fichier est connu comme absent.
    pub(super) fn file(&self, repo: &RepoName, sha: &str, path: &str) -> Option<Content> {
        self.files
            .get(&(key(repo), sha.to_owned(), path.to_owned()))
    }

    pub(super) fn insert_file(
        &self,
        repo: &RepoName,
        sha: &str,
        path: &str,
        content: Option<&[u8]>,
    ) {
        self.files.insert(
            (key(repo), sha.to_owned(), path.to_owned()),
            content.map(Arc::from),
        );
    }
}
