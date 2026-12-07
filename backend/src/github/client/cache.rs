//! Cache en mémoire partagé entre analyses, borné en octets (ADR 0004) : contenu d'un fichier
//! par (dépôt, SHA, chemin), immuable ; visibilité d'un dépôt, résolution d'une ref (réussie ou
//! non) et absence d'un fichier, 5 minutes. Les autres échecs ne sont pas gardés.

use std::sync::Arc;
use std::time::Duration;

use moka::sync::Cache;

use crate::github::name::RepoName;
use crate::github::source::RepoInfo;

pub(super) const MUTABLE_TTL: Duration = Duration::from_secs(5 * 60);
const FILES_BYTES: u64 = 64 * 1024 * 1024;
const ABSENT_BYTES: u64 = 2 * 1024 * 1024;
const REPOSITORIES_BYTES: u64 = 2 * 1024 * 1024;
const COMMITS_BYTES: u64 = 2 * 1024 * 1024;
/// Coût fixe d'une entrée (structures du cache), estimé et non mesuré.
const ENTRY_OVERHEAD: usize = 128;

type FileKey = (String, String, String);
/// `None` : la ref n'existe pas.
type Commit = Option<Arc<str>>;

fn weight(bytes: usize) -> u32 {
    u32::try_from(bytes.saturating_add(ENTRY_OVERHEAD)).unwrap_or(u32::MAX)
}

/// GitHub ignore la casse de `owner/repo`.
fn key(repo: &RepoName) -> String {
    repo.full().to_ascii_lowercase()
}

fn file_key(repo: &RepoName, sha: &str, path: &str) -> FileKey {
    (key(repo), sha.to_owned(), path.to_owned())
}

pub(super) struct Caches {
    files: Cache<FileKey, Arc<[u8]>>,
    absent: Cache<FileKey, ()>,
    repositories: Cache<String, RepoInfo>,
    commits: Cache<(String, String), Commit>,
}

impl Caches {
    /// `ttl` : durée de ce qui peut changer ([`MUTABLE_TTL`] hors tests).
    pub(super) fn new(ttl: Duration) -> Self {
        Self {
            files: Cache::builder()
                .max_capacity(FILES_BYTES)
                .weigher(|(repo, sha, path): &FileKey, content: &Arc<[u8]>| {
                    weight(repo.len() + sha.len() + path.len() + content.len())
                })
                .build(),
            absent: Cache::builder()
                .max_capacity(ABSENT_BYTES)
                .weigher(|(repo, sha, path): &FileKey, (): &()| {
                    weight(repo.len() + sha.len() + path.len())
                })
                .time_to_live(ttl)
                .build(),
            repositories: Cache::builder()
                .max_capacity(REPOSITORIES_BYTES)
                .weigher(|repo: &String, info: &RepoInfo| {
                    weight(repo.len() * 2 + info.default_branch.len())
                })
                .time_to_live(ttl)
                .build(),
            commits: Cache::builder()
                .max_capacity(COMMITS_BYTES)
                .weigher(|(repo, git_ref): &(String, String), sha: &Commit| {
                    weight(repo.len() + git_ref.len() + sha.as_ref().map_or(0, |s| s.len()))
                })
                .time_to_live(ttl)
                .build(),
        }
    }

    pub(super) fn repository(&self, repo: &RepoName) -> Option<RepoInfo> {
        self.repositories.get(&key(repo))
    }

    pub(super) fn insert_repository(&self, repo: &RepoName, info: &RepoInfo) {
        self.repositories.insert(key(repo), info.clone());
    }

    /// `Some(None)` : la ref est connue comme inexistante.
    pub(super) fn commit(&self, repo: &RepoName, git_ref: &str) -> Option<Option<String>> {
        self.commits
            .get(&(key(repo), git_ref.to_owned()))
            .map(|sha| sha.map(|s| s.to_string()))
    }

    pub(super) fn insert_commit(&self, repo: &RepoName, git_ref: &str, sha: Option<&str>) {
        self.commits
            .insert((key(repo), git_ref.to_owned()), sha.map(Arc::from));
    }

    /// `Some(None)` : le fichier est connu comme absent.
    pub(super) fn file(&self, repo: &RepoName, sha: &str, path: &str) -> Option<Option<Arc<[u8]>>> {
        let key = file_key(repo, sha, path);
        match self.files.get(&key) {
            Some(content) => Some(Some(content)),
            None => self.absent.get(&key).map(|()| None),
        }
    }

    pub(super) fn insert_file(&self, repo: &RepoName, sha: &str, path: &str, content: &[u8]) {
        self.files
            .insert(file_key(repo, sha, path), Arc::from(content));
    }

    pub(super) fn insert_absent_file(&self, repo: &RepoName, sha: &str, path: &str) {
        self.absent.insert(file_key(repo, sha, path), ());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_can_change_lives_five_minutes_and_file_contents_do_not_expire() {
        let caches = Caches::new(MUTABLE_TTL);
        let five = Some(Duration::from_secs(300));
        assert_eq!(caches.repositories.policy().time_to_live(), five);
        assert_eq!(caches.commits.policy().time_to_live(), five);
        assert_eq!(caches.absent.policy().time_to_live(), five);
        assert_eq!(caches.files.policy().time_to_live(), None);
    }
}
