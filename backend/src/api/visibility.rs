//! Vérification, à la lecture d'un instantané, que ses dépôts sont toujours publics
//! ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md), « Dépôt devenu privé »).
//!
//! L'instantané est montré entier, ou pas du tout. Ordre : constats en cache (un « non public »
//! donne `404`, tous publics donnent `200`), débit du client, place, puis les appels à GitHub,
//! en série. Aucun résultat périmé n'est utilisé.

use std::net::IpAddr;
use std::num::NonZeroU32;
use std::sync::Arc;
use std::time::{Duration, Instant};

use governor::clock::{Clock, DefaultClock};
use governor::{DefaultDirectRateLimiter, Quota, RateLimiter};
use moka::sync::Cache;
use time::OffsetDateTime;
use tokio::sync::Semaphore;

use super::Provider;
use super::config::VerificationConfig;
use super::limit::ClientLimiter;
use super::problem::{Problem, quota_retry_after};
use crate::github::{ApiError, PublicRepository, RepoName, Repository};

/// Taille du cache des constats : un nom et un identifiant par dépôt.
const VERDICTS_BYTES: u64 = 2 * 1024 * 1024;
/// Coût fixe d'une entrée (structures du cache), estimé et non mesuré, comme pour le cache de
/// GitHub.
const ENTRY_OVERHEAD: usize = 128;
/// `Retry-After` quand toutes les places de vérification sont prises, ou que le délai est
/// dépassé (ce qui est constaté reste en cache : réessayer avance).
const SHORT_RETRY_AFTER: u64 = 10;
/// `Retry-After` après une panne ou une réponse inattendue de GitHub.
const FAILURE_RETRY_AFTER: u64 = 30;
/// `Retry-After` après un `401` : le client de GitHub se met en pause 60 secondes.
const UNAUTHORIZED_RETRY_AFTER: u64 = 60;

/// Ce que GitHub a dit d'un nom de dépôt.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Verdict {
    /// Public, avec son identifiant numérique.
    Public(u64),
    /// `404`, privé ou interne.
    NotPublic,
}

impl Verdict {
    /// Le dépôt enregistré à l'analyse est toujours celui-là : même identifiant. Un identifiant
    /// différent est un dépôt supprimé et recréé, ou un nom repris par un autre.
    fn admits(self, repository: &PublicRepository) -> bool {
        self == Self::Public(repository.id)
    }
}

/// GitHub ignore la casse de `owner/repo`.
fn key(name: &RepoName) -> String {
    name.full().to_ascii_lowercase()
}

pub(super) struct Verifier {
    /// Constats par nom de dépôt, communs à tous les instantanés, 15 minutes, bornés. Distinct
    /// du cache de visibilité des analyses (5 minutes) : la vérification ne le lit pas.
    verdicts: Cache<String, Verdict>,
    /// Lectures par client qui exigent GitHub.
    clients: ClientLimiter,
    /// Appels de vérification, tous clients : le reste du quota va aux analyses.
    budget: DefaultDirectRateLimiter,
    /// Vérifications simultanées.
    places: Arc<Semaphore>,
    /// Durée d'une vérification.
    timeout: Duration,
}

/// Un quota de `per_hour` jetons par heure et `burst` d'emblée, au moins un de chaque.
fn hourly(per_hour: u32, burst: u32) -> (NonZeroU32, NonZeroU32) {
    (
        NonZeroU32::new(per_hour).unwrap_or(NonZeroU32::MIN),
        NonZeroU32::new(burst).unwrap_or(NonZeroU32::MIN),
    )
}

impl Verifier {
    pub(super) fn new(config: &VerificationConfig) -> Self {
        let (reads, reads_burst) = hourly(config.reads_per_hour, config.reads_burst);
        let (calls, calls_burst) = hourly(config.calls_per_hour, config.calls_burst);
        Self {
            verdicts: Cache::builder()
                .max_capacity(VERDICTS_BYTES)
                .weigher(|name: &String, _: &Verdict| {
                    u32::try_from(name.len().saturating_add(ENTRY_OVERHEAD)).unwrap_or(u32::MAX)
                })
                .time_to_live(config.ttl)
                .build(),
            clients: ClientLimiter::with_quota(reads, reads_burst),
            budget: RateLimiter::direct(Quota::per_hour(calls).allow_burst(calls_burst)),
            places: Arc::new(Semaphore::new(config.concurrent.max(1))),
            timeout: config.timeout,
        }
    }

    /// Vrai si tous les dépôts sont encore publics et les mêmes, faux si l'un d'eux ne l'est
    /// plus (l'instantané est alors masqué).
    ///
    /// # Errors
    /// `rate_limited` si le client a épuisé ses lectures qui demandent GitHub ;
    /// `snapshot_unavailable` si GitHub ne permet pas de conclure (quota, panne, délai, budget,
    /// places) : dans ce cas, on ne montre pas.
    pub(super) async fn is_public<P: Provider>(
        &self,
        provider: &P,
        client: IpAddr,
        repositories: &[PublicRepository],
    ) -> Result<bool, Problem> {
        // Un « non public » déjà constaté l'emporte sur tout le reste, même sur un dépôt dont le
        // constat manque.
        let mut unknown = Vec::new();
        for repository in repositories {
            match self.verdicts.get(&key(&repository.name)) {
                Some(verdict) if !verdict.admits(repository) => return Ok(false),
                Some(_) => {}
                None => unknown.push(repository),
            }
        }
        if unknown.is_empty() {
            return Ok(true);
        }
        self.clients
            .check(client)
            .map_err(|retry_after| Problem::RateLimited { retry_after })?;
        let _place = Arc::clone(&self.places).try_acquire_owned().map_err(|_| {
            Problem::SnapshotUnavailable {
                retry_after: SHORT_RETRY_AFTER,
            }
        })?;
        tokio::time::timeout(self.timeout, self.verify(provider, &unknown))
            .await
            .unwrap_or(Err(Problem::SnapshotUnavailable {
                retry_after: SHORT_RETRY_AFTER,
            }))
    }

    /// Interroge GitHub dépôt par dépôt, en série, jusqu'au premier qui n'est plus public.
    async fn verify<P: Provider>(
        &self,
        provider: &P,
        unknown: &[&PublicRepository],
    ) -> Result<bool, Problem> {
        let api = provider.for_verification(Instant::now() + self.timeout);
        for repository in unknown {
            let name = key(&repository.name);
            // Un autre lecteur a pu le constater depuis le premier passage.
            if let Some(verdict) = self.verdicts.get(&name) {
                if !verdict.admits(repository) {
                    return Ok(false);
                }
                continue;
            }
            self.take_call()?;
            let reply = api.repository(&repository.name).await;
            // Les redirections suivies sont des appels aussi ; le dépôt est déjà interrogé.
            for _ in 0..reply.redirects {
                let _ = self.budget.check();
            }
            let verdict = match reply.result {
                Ok(info) => Verdict::Public(info.id),
                Err(ApiError::NotFound) => Verdict::NotPublic,
                Err(error) => return Err(unavailable(error)),
            };
            self.verdicts.insert(name, verdict);
            if !verdict.admits(repository) {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// Un appel de plus au budget, ou le délai avant le prochain jeton.
    fn take_call(&self) -> Result<(), Problem> {
        self.budget.check().map_err(|not_until| {
            let wait = not_until.wait_time_from(DefaultClock::default().now());
            Problem::SnapshotUnavailable {
                retry_after: (wait.as_secs() + u64::from(wait.subsec_nanos() > 0)).max(1),
            }
        })
    }
}

/// Pourquoi GitHub ne permet pas de conclure, et quand réessayer.
fn unavailable(error: ApiError) -> Problem {
    let retry_after = match error {
        ApiError::QuotaExhausted { reset_at } => {
            quota_retry_after(reset_at, OffsetDateTime::now_utc())
        }
        ApiError::Unauthorized => UNAUTHORIZED_RETRY_AFTER,
        ApiError::DeadlineExceeded => SHORT_RETRY_AFTER,
        ApiError::NotFound | ApiError::TooLarge | ApiError::Unreadable | ApiError::AccessDenied => {
            FAILURE_RETRY_AFTER
        }
    };
    Problem::SnapshotUnavailable { retry_after }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unavailable_github_says_when_to_come_back() {
        let retry = |error| match unavailable(error) {
            Problem::SnapshotUnavailable { retry_after } => retry_after,
            other => panic!("{other:?}"),
        };
        let soon = OffsetDateTime::now_utc() + time::Duration::seconds(5);
        let later = OffsetDateTime::now_utc() + time::Duration::minutes(10);
        assert_eq!(retry(ApiError::QuotaExhausted { reset_at: soon }), 60);
        let wait = retry(ApiError::QuotaExhausted { reset_at: later });
        assert!((599..=601).contains(&wait), "{wait}");
        assert_eq!(retry(ApiError::Unauthorized), 60);
        assert_eq!(retry(ApiError::DeadlineExceeded), 10);
        for error in [
            ApiError::Unreadable,
            ApiError::AccessDenied,
            ApiError::TooLarge,
        ] {
            assert!((10..=60).contains(&retry(error)));
        }
    }
}
