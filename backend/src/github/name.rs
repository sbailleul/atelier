//! Validation des noms lus dans un YAML ou une URL, tous hostiles (ADR 0004, « SSRF et entrées
//! hostiles »). Aucun nom n'est utilisé pour une requête ou une URL sans être passé ici.

const MAX_PATH_LEN: usize = 255;
const MAX_REF_LEN: usize = 255;

/// Dépôt `owner/repo` validé.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct RepoName {
    owner: String,
    repo: String,
}

impl RepoName {
    /// `owner` : `[A-Za-z0-9-]{1,39}` ; `repo` : `[A-Za-z0-9._-]{1,100}`, hors `.` et `..`.
    #[must_use]
    pub fn new(owner: &str, repo: &str) -> Option<Self> {
        let owner_ok = (1..=39).contains(&owner.len())
            && owner
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-');
        let repo_ok = (1..=100).contains(&repo.len())
            && repo != "."
            && repo != ".."
            && repo
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'));
        (owner_ok && repo_ok).then(|| Self {
            owner: owner.to_owned(),
            repo: repo.to_owned(),
        })
    }

    /// Lit `owner/repo`.
    #[must_use]
    pub fn parse(full: &str) -> Option<Self> {
        let (owner, repo) = full.split_once('/')?;
        Self::new(owner, repo)
    }

    #[must_use]
    pub fn owner(&self) -> &str {
        &self.owner
    }

    #[must_use]
    pub fn repo(&self) -> &str {
        &self.repo
    }

    #[must_use]
    pub fn full(&self) -> String {
        format!("{}/{}", self.owner, self.repo)
    }
}

fn valid_segments(text: &str, max_len: usize, allowed: impl Fn(u8) -> bool) -> bool {
    !text.is_empty()
        && text.len() <= max_len
        && text
            .split('/')
            .all(|s| !s.is_empty() && s != "." && s != ".." && s.bytes().all(&allowed))
}

/// Chemin dans un dépôt : segments non vides, ni `.` ni `..`, caractères `[A-Za-z0-9._+-]`.
/// Ces caractères n'ont pas besoin d'être encodés dans un chemin d'URL.
#[must_use]
pub fn valid_path(path: &str) -> bool {
    valid_segments(path, MAX_PATH_LEN, |b| {
        b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'+' | b'-')
    })
}

/// `@ref` : mêmes règles que les chemins (une branche peut contenir `/`). Aucun `?`, `#`,
/// `%` ni `&` : une ref ne peut pas ajouter de paramètre de requête.
#[must_use]
pub fn valid_ref(git_ref: &str) -> bool {
    !git_ref.contains("..")
        && valid_segments(git_ref, MAX_REF_LEN, |b| {
            b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'+' | b'-')
        })
}

/// Texte non fiable raccourci à `max` caractères, pour un nom ou un libellé.
#[must_use]
pub fn truncate_chars(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repo_names() {
        assert!(RepoName::new("actions", "checkout").is_some());
        assert!(RepoName::new("a-b", "x.y_z-1").is_some());
        assert!(RepoName::new("", "r").is_none());
        assert!(RepoName::new("o_o", "r").is_none());
        assert!(RepoName::new(&"a".repeat(40), "r").is_none());
        assert!(RepoName::new("o", "..").is_none());
        assert!(RepoName::new("o", ".").is_none());
        assert!(RepoName::new("o", "r/x").is_none());
        assert!(RepoName::new("o", "r?x=1").is_none());
        assert!(RepoName::new("o", &"r".repeat(101)).is_none());
        assert_eq!(RepoName::parse("o/r").map(|n| n.full()), Some("o/r".into()));
        assert!(RepoName::parse("o").is_none());
        assert!(RepoName::parse("o/r/x").is_none());
    }

    #[test]
    fn paths_and_refs() {
        assert!(valid_path(".github/workflows/ci.yml"));
        assert!(valid_path("a/b-c/d.e"));
        assert!(!valid_path(""));
        assert!(!valid_path("a//b"));
        assert!(!valid_path("../x"));
        assert!(!valid_path("a/./b"));
        assert!(!valid_path("a/b/"));
        assert!(!valid_path("a b"));
        assert!(!valid_path("a\nb"));
        assert!(!valid_path("a%2fb"));
        assert!(valid_ref("v4"));
        assert!(valid_ref("release/v1.2+3"));
        assert!(!valid_ref("a?b=c"));
        assert!(!valid_ref("a#b"));
        assert!(!valid_ref("a..b/.."));
        assert!(!valid_ref(&"a".repeat(256)));
    }

    #[test]
    fn truncation_respects_chars() {
        assert_eq!(truncate_chars("abc", 5), "abc");
        assert_eq!(truncate_chars("éééé", 2), "éé…");
    }
}
