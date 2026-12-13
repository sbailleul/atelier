//! Erreurs de l'API (`Problem` du contrat, RFC 9457 complétée par `code`).
//!
//! `title` est un libellé de diagnostic en anglais, fixe pour un `code` ; `detail` n'est pas
//! émis : le front écrit les textes
//! ([ADR 0008](../../../docs/adr/0008-internationalisation.md)).

use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use time::OffsetDateTime;
use utoipa::ToSchema;

use crate::graph::AnalysisError;

/// `Retry-After` d'une réponse `busy`.
const BUSY_RETRY_AFTER: u64 = 10;
/// Le contrat exige 60 au moins pour `provider_quota_exhausted`, même si GitHub annonce
/// moins (ADR 0004).
const MIN_QUOTA_RETRY_AFTER: u64 = 60;

// `code` du contrat : liste fermée.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
enum Code {
    InvalidRequest,
    InvalidRepositoryUrl,
    UnsupportedHost,
    RepositoryNotFound,
    NoWorkflows,
    RateLimited,
    ProviderError,
    ProviderAccessDenied,
    ProviderQuotaExhausted,
    Busy,
    AnalysisTimeout,
    AnalysisExpired,
    SnapshotNotFound,
    SnapshotStorageFull,
    SnapshotUnavailable,
    InternalError,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Problem {
    InvalidRequest,
    InvalidRepositoryUrl,
    UnsupportedHost,
    RepositoryNotFound,
    NoWorkflows,
    RateLimited {
        retry_after: u64,
    },
    Internal,
    ProviderError,
    ProviderAccessDenied,
    ProviderQuotaExhausted {
        retry_after: u64,
    },
    Busy,
    AnalysisTimeout,
    AnalysisExpired,
    SnapshotNotFound,
    SnapshotStorageFull,
    /// Impossible de vérifier que les dépôts sont toujours publics.
    SnapshotUnavailable {
        retry_after: u64,
    },
}

impl Problem {
    pub(super) fn from_analysis(error: AnalysisError, now: OffsetDateTime) -> Self {
        match error {
            AnalysisError::RepositoryNotFound => Self::RepositoryNotFound,
            AnalysisError::AccessDenied => Self::ProviderAccessDenied,
            AnalysisError::NoWorkflows => Self::NoWorkflows,
            AnalysisError::QuotaExhausted { reset_at } => Self::ProviderQuotaExhausted {
                retry_after: quota_retry_after(reset_at, now),
            },
            AnalysisError::Timeout => Self::AnalysisTimeout,
            AnalysisError::Provider => Self::ProviderError,
        }
    }

    const fn description(self) -> (StatusCode, Code, &'static str) {
        use Code as C;
        use StatusCode as S;
        match self {
            Self::InvalidRequest => (S::BAD_REQUEST, C::InvalidRequest, "Invalid request"),
            Self::InvalidRepositoryUrl => (
                S::BAD_REQUEST,
                C::InvalidRepositoryUrl,
                "Invalid repository URL",
            ),
            Self::UnsupportedHost => (S::BAD_REQUEST, C::UnsupportedHost, "Unsupported host"),
            Self::RepositoryNotFound => {
                (S::NOT_FOUND, C::RepositoryNotFound, "Repository not found")
            }
            Self::NoWorkflows => (S::UNPROCESSABLE_ENTITY, C::NoWorkflows, "No workflows"),
            Self::RateLimited { .. } => (S::TOO_MANY_REQUESTS, C::RateLimited, "Rate limited"),
            Self::Internal => (S::INTERNAL_SERVER_ERROR, C::InternalError, "Internal error"),
            Self::ProviderError => (S::BAD_GATEWAY, C::ProviderError, "Provider error"),
            Self::ProviderAccessDenied => (
                S::BAD_GATEWAY,
                C::ProviderAccessDenied,
                "Provider access denied",
            ),
            Self::ProviderQuotaExhausted { .. } => (
                S::SERVICE_UNAVAILABLE,
                C::ProviderQuotaExhausted,
                "Provider quota exhausted",
            ),
            Self::Busy => (S::SERVICE_UNAVAILABLE, C::Busy, "Too many analyses running"),
            Self::AnalysisTimeout => (S::GATEWAY_TIMEOUT, C::AnalysisTimeout, "Analysis timed out"),
            Self::AnalysisExpired => (S::NOT_FOUND, C::AnalysisExpired, "Analysis expired"),
            Self::SnapshotNotFound => (S::NOT_FOUND, C::SnapshotNotFound, "Snapshot not found"),
            Self::SnapshotStorageFull => (
                S::SERVICE_UNAVAILABLE,
                C::SnapshotStorageFull,
                "Snapshot storage full",
            ),
            Self::SnapshotUnavailable { .. } => (
                S::SERVICE_UNAVAILABLE,
                C::SnapshotUnavailable,
                "Snapshot unavailable",
            ),
        }
    }

    const fn retry_after(self) -> Option<u64> {
        match self {
            Self::RateLimited { retry_after }
            | Self::ProviderQuotaExhausted { retry_after }
            | Self::SnapshotUnavailable { retry_after } => Some(retry_after),
            Self::Busy => Some(BUSY_RETRY_AFTER),
            _ => None,
        }
    }
}

/// Secondes jusqu'à l'échéance du quota, arrondies au-dessus, 60 au moins.
pub(super) fn quota_retry_after(reset_at: OffsetDateTime, now: OffsetDateTime) -> u64 {
    let wait = reset_at - now;
    let seconds = wait.whole_seconds() + i64::from(wait.subsec_nanoseconds() > 0);
    u64::try_from(seconds)
        .unwrap_or(0)
        .max(MIN_QUOTA_RETRY_AFTER)
}

/// Erreur au format RFC 9457, complétée par `code`
#[derive(Serialize, ToSchema)]
#[schema(as = Problem)]
pub(super) struct Body {
    /// Diagnostic en anglais, fixe pour un `code` ; jamais affiché au visiteur
    title: &'static str,
    status: u16,
    #[schema(inline)]
    code: Code,
}

impl IntoResponse for Problem {
    fn into_response(self) -> Response {
        let (status, code, title) = self.description();
        let body = Body {
            title,
            status: status.as_u16(),
            code,
        };
        let mut response = (status, axum::Json(body)).into_response();
        let headers = response.headers_mut();
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/problem+json"),
        );
        if let Some(seconds) = self.retry_after() {
            headers.insert(header::RETRY_AFTER, HeaderValue::from(seconds));
        }
        response
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quota_retry_after_is_at_least_sixty_seconds_and_rounded_up() {
        let now = OffsetDateTime::UNIX_EPOCH;
        let after = |ms: i64| quota_retry_after(now + time::Duration::milliseconds(ms), now);
        assert_eq!(after(-5_000), 60);
        assert_eq!(after(0), 60);
        assert_eq!(after(5_000), 60);
        assert_eq!(after(59_001), 60);
        assert_eq!(after(600_000), 600);
        assert_eq!(after(600_001), 601);
    }
}
