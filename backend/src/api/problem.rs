//! Erreurs de l'API (`Problem` du contrat, RFC 9457 complétée par `code`).
//!
//! `title` est un libellé de diagnostic en anglais, fixe pour un `code` ; `detail` n'est pas
//! émis : le front écrit les textes
//! ([ADR 0008](../../../docs/adr/0008-internationalisation.md)).

use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use time::OffsetDateTime;

use crate::graph::AnalysisError;

/// `Retry-After` d'une réponse `busy`.
const BUSY_RETRY_AFTER: u64 = 10;
/// Le contrat exige 60 au moins pour `provider_quota_exhausted`, même si GitHub annonce
/// moins (ADR 0004).
const MIN_QUOTA_RETRY_AFTER: u64 = 60;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Problem {
    InvalidRequest,
    InvalidRepositoryUrl,
    UnsupportedHost,
    RepositoryNotFound,
    NoWorkflows,
    RateLimited { retry_after: u64 },
    Internal,
    ProviderError,
    ProviderAccessDenied,
    ProviderQuotaExhausted { retry_after: u64 },
    Busy,
    AnalysisTimeout,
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

    const fn description(self) -> (StatusCode, &'static str, &'static str) {
        use StatusCode as S;
        match self {
            Self::InvalidRequest => (S::BAD_REQUEST, "invalid_request", "Invalid request"),
            Self::InvalidRepositoryUrl => (
                S::BAD_REQUEST,
                "invalid_repository_url",
                "Invalid repository URL",
            ),
            Self::UnsupportedHost => (S::BAD_REQUEST, "unsupported_host", "Unsupported host"),
            Self::RepositoryNotFound => {
                (S::NOT_FOUND, "repository_not_found", "Repository not found")
            }
            Self::NoWorkflows => (S::UNPROCESSABLE_ENTITY, "no_workflows", "No workflows"),
            Self::RateLimited { .. } => (S::TOO_MANY_REQUESTS, "rate_limited", "Rate limited"),
            Self::Internal => (S::INTERNAL_SERVER_ERROR, "internal_error", "Internal error"),
            Self::ProviderError => (S::BAD_GATEWAY, "provider_error", "Provider error"),
            Self::ProviderAccessDenied => (
                S::BAD_GATEWAY,
                "provider_access_denied",
                "Provider access denied",
            ),
            Self::ProviderQuotaExhausted { .. } => (
                S::SERVICE_UNAVAILABLE,
                "provider_quota_exhausted",
                "Provider quota exhausted",
            ),
            Self::Busy => (S::SERVICE_UNAVAILABLE, "busy", "Too many analyses running"),
            Self::AnalysisTimeout => (S::GATEWAY_TIMEOUT, "analysis_timeout", "Analysis timed out"),
        }
    }

    const fn retry_after(self) -> Option<u64> {
        match self {
            Self::RateLimited { retry_after } | Self::ProviderQuotaExhausted { retry_after } => {
                Some(retry_after)
            }
            Self::Busy => Some(BUSY_RETRY_AFTER),
            _ => None,
        }
    }
}

/// Secondes jusqu'à l'échéance du quota, arrondies au-dessus, 60 au moins.
fn quota_retry_after(reset_at: OffsetDateTime, now: OffsetDateTime) -> u64 {
    let wait = reset_at - now;
    let seconds = wait.whole_seconds() + i64::from(wait.subsec_nanoseconds() > 0);
    u64::try_from(seconds)
        .unwrap_or(0)
        .max(MIN_QUOTA_RETRY_AFTER)
}

#[derive(Serialize)]
struct Body {
    title: &'static str,
    status: u16,
    code: &'static str,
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
