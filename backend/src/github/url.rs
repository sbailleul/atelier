//! URL saisie par l'utilisateur et URL construites par le back
//! ([ADR 0004](../../../docs/adr/0004-recuperation-github.md), « SSRF et entrées hostiles »).
//!
//! L'URL saisie n'est jamais appelée : on n'en retient que `owner` et `repo`.

use super::name::RepoName;

const PREFIX: &str = "https://github.com/";
/// `repositoryUrl.maxLength` du contrat, en caractères.
const MAX_URL_CHARS: usize = 200;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UrlError {
    /// URL `https` valide vers un autre hôte (`unsupported_host`).
    UnsupportedHost,
    /// Toute autre valeur refusée (`invalid_repository_url`).
    Invalid,
}

impl std::fmt::Display for UrlError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::UnsupportedHost => "unsupported host",
            Self::Invalid => "invalid repository url",
        })
    }
}

impl std::error::Error for UrlError {}

/// Accepte `https://github.com/{owner}/{repo}`, avec `/` final ou `.git` facultatifs.
///
/// # Errors
/// Voir [`UrlError`].
pub fn parse_repository_url(input: &str) -> Result<RepoName, UrlError> {
    if input.chars().count() > MAX_URL_CHARS {
        return Err(UrlError::Invalid);
    }
    // Comparaison textuelle : un analyseur d'URL effacerait un port par défaut ou
    // normaliserait la casse de l'hôte, deux formes que le contrat ne permet pas.
    let Some(rest) = input.strip_prefix(PREFIX) else {
        return Err(classify(input));
    };
    let rest = rest.strip_suffix('/').unwrap_or(rest);
    let rest = rest.strip_suffix(".git").unwrap_or(rest);
    RepoName::parse(rest).ok_or(UrlError::Invalid)
}

fn classify(input: &str) -> UrlError {
    let other_host = reqwest::Url::parse(input).is_ok_and(|url| {
        url.scheme() == "https"
            && url.username().is_empty()
            && url.password().is_none()
            && url
                .host_str()
                .is_some_and(|h| h != "github.com" && h != "www.github.com")
    });
    // `https:host` ou `https:\\host` sont tolérés par l'analyseur, pas par nous.
    if other_host && input.starts_with("https://") {
        UrlError::UnsupportedHost
    } else {
        UrlError::Invalid
    }
}

/// Encode un segment de chemin : seuls les caractères « non réservés » (RFC 3986) restent.
fn encode_segment(segment: &str, out: &mut String) {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    for byte in segment.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(char::from(byte));
        } else {
            out.push('%');
            out.push(char::from(HEX[usize::from(byte >> 4)]));
            out.push(char::from(HEX[usize::from(byte & 0x0f)]));
        }
    }
}

/// Encode un chemin segment par segment, en gardant les `/`.
///
/// `None` si un segment est vide, `.` ou `..` : un analyseur d'URL les résoudrait, même
/// encodés, et la requête changerait de cible.
pub(crate) fn encode_path(path: &str) -> Option<String> {
    let mut out = String::with_capacity(path.len());
    for (index, segment) in path.split('/').enumerate() {
        if matches!(segment, "" | "." | "..") {
            return None;
        }
        if index > 0 {
            out.push('/');
        }
        encode_segment(segment, &mut out);
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn full(input: &str) -> Result<String, UrlError> {
        parse_repository_url(input).map(|n| n.full())
    }

    #[test]
    fn accepted_forms() {
        for input in [
            "https://github.com/o/r",
            "https://github.com/o/r/",
            "https://github.com/o/r.git",
            "https://github.com/o/r.git/",
        ] {
            assert_eq!(full(input), Ok("o/r".to_owned()), "{input}");
        }
        assert_eq!(full("https://github.com/o/.github"), Ok("o/.github".into()));
    }

    #[test]
    fn other_hosts_are_unsupported() {
        for input in [
            "https://gitlab.com/o/r",
            "https://api.github.com/repos/o/r",
            "https://github.com.evil.test/o/r",
            "https://127.0.0.1/o/r",
            "https://[::1]/o/r",
            "https://169.254.169.254/latest",
        ] {
            assert_eq!(full(input), Err(UrlError::UnsupportedHost), "{input}");
        }
    }

    #[test]
    fn everything_else_is_invalid() {
        for input in [
            "",
            "github.com/o/r",
            "http://github.com/o/r",
            "http://gitlab.com/o/r",
            "file:///etc/passwd",
            "https:gitlab.com/o/r",
            "HTTPS://github.com/o/r",
            "https://GitHub.com/o/r",
            "https://www.github.com/o/r",
            "https://github.com:443/o/r",
            "https://github.com:8443/o/r",
            "https://user@github.com/o/r",
            "https://github.com@evil.test/o/r",
            "https://github.com/o",
            "https://github.com/o/r/tree/main",
            "https://github.com/o/r?x=1",
            "https://github.com/o/r#f",
            "https://github.com/o/..",
            "https://github.com/o/.",
            "https://github.com/o/.git",
            "https://github.com/o/%2e%2e",
            "https://github.com/o/r ",
            "https://github.com/o/r//",
        ] {
            assert_eq!(full(input), Err(UrlError::Invalid), "{input}");
        }
        let long = format!("https://github.com/o/{}", "r".repeat(200));
        assert_eq!(full(&long), Err(UrlError::Invalid));
    }

    #[test]
    fn path_encoding_is_per_segment_and_refuses_dot_segments() {
        assert_eq!(encode_path("a/b.yml"), Some("a/b.yml".into()));
        assert_eq!(
            encode_path("d/my ci é?#%\\.yml"),
            Some("d/my%20ci%20%C3%A9%3F%23%25%5C.yml".into())
        );
        assert_eq!(encode_path("a/%2e%2e"), Some("a/%252e%252e".into()));
        for bad in ["", "a//b", "../a", "a/..", "./a", "a/"] {
            assert_eq!(encode_path(bad), None, "{bad}");
        }
    }
}
