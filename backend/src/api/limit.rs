//! Débit par client et identité du client
//! ([ADR 0005](../../../docs/adr/0005-bornes-et-debit.md)). L'adresse reste en mémoire et
//! n'est jamais journalisée.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::num::NonZeroU32;
use std::sync::Arc;
use std::time::Duration;

use axum::http::HeaderMap;
use governor::clock::{Clock, DefaultClock};
use governor::{DefaultDirectRateLimiter, Quota, RateLimiter};
use moka::policy::EvictionPolicy;
use moka::sync::Cache;

const PER_HOUR: NonZeroU32 = match NonZeroU32::new(10) {
    Some(n) => n,
    None => NonZeroU32::MIN,
};
const BURST: NonZeroU32 = match NonZeroU32::new(3) {
    Some(n) => n,
    None => NonZeroU32::MIN,
};
/// Clients suivis au plus ; au-delà, le moins récemment vu est oublié.
const MAX_CLIENTS: u64 = 10_000;
/// Après 18 minutes sans requête la rafale est reconstituée : oublier le client ne change rien.
const FORGET_AFTER: Duration = Duration::from_secs(20 * 60);
const CLIENT_IP_HEADER: &str = "x-client-ip";
/// `maxLength` de `X-Client-IP` au contrat.
const MAX_HEADER_LEN: usize = 45;

pub(super) struct ClientLimiter {
    clients: Cache<IpAddr, Arc<DefaultDirectRateLimiter>>,
}

impl ClientLimiter {
    pub(super) fn new() -> Self {
        Self {
            clients: Cache::builder()
                .max_capacity(MAX_CLIENTS)
                // LRU : avec la politique par défaut, un nouveau client pourrait ne pas être
                // retenu quand le cache est plein, et n'être jamais limité.
                .eviction_policy(EvictionPolicy::lru())
                .time_to_idle(FORGET_AFTER)
                .build(),
        }
    }

    /// Consomme un jeton, ou rend le nombre de secondes avant le prochain.
    pub(super) fn check(&self, client: IpAddr) -> Result<(), u64> {
        let quota = Quota::per_hour(PER_HOUR).allow_burst(BURST);
        let limiter = self
            .clients
            .get_with(client, || Arc::new(RateLimiter::direct(quota)));
        limiter.check().map_err(|not_until| {
            let wait = not_until.wait_time_from(DefaultClock::default().now());
            (wait.as_secs() + u64::from(wait.subsec_nanos() > 0)).max(1)
        })
    }
}

/// Adresse qui porte la limite : `X-Client-IP` si le back est configuré pour s'y fier et
/// qu'elle est lisible, sinon l'adresse de la connexion. IPv6 est regroupé par préfixe /64.
pub(super) fn client_key(trust_header: bool, headers: &HeaderMap, peer: Option<IpAddr>) -> IpAddr {
    let declared = trust_header.then(|| header_address(headers)).flatten();
    let address = declared
        .or(peer)
        .unwrap_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED));
    // Une adresse IPv4 écrite en IPv6 (`::ffff:a.b.c.d`) reste une adresse IPv4.
    match address.to_canonical() {
        IpAddr::V4(v4) => IpAddr::V4(v4),
        IpAddr::V6(v6) => IpAddr::V6(Ipv6Addr::from_bits(v6.to_bits() & (u128::MAX << 64))),
    }
}

/// Une seule valeur : plusieurs en-têtes signifient que le front ne l'a pas écrasée.
fn header_address(headers: &HeaderMap) -> Option<IpAddr> {
    let mut values = headers.get_all(CLIENT_IP_HEADER).iter();
    let value = values.next()?.to_str().ok()?;
    if values.next().is_some() || value.len() > MAX_HEADER_LEN {
        return None;
    }
    value.parse().ok()
}

#[cfg(test)]
mod tests {
    use axum::http::HeaderValue;

    use super::*;

    fn ip(text: &str) -> IpAddr {
        text.parse().unwrap()
    }

    fn headers(values: &[&str]) -> HeaderMap {
        let mut map = HeaderMap::new();
        for value in values {
            map.append(CLIENT_IP_HEADER, HeaderValue::from_str(value).unwrap());
        }
        map
    }

    #[test]
    fn header_is_used_only_when_trusted_and_readable() {
        let peer = Some(ip("10.0.0.1"));
        let key = |trust, values: &[&str]| client_key(trust, &headers(values), peer);
        assert_eq!(key(false, &["192.0.2.1"]), ip("10.0.0.1"));
        assert_eq!(key(true, &["192.0.2.1"]), ip("192.0.2.1"));
        assert_eq!(key(true, &[]), ip("10.0.0.1"));
        for bad in ["", "unknown", "192.0.2.1, 192.0.2.2", &"1".repeat(46)] {
            assert_eq!(key(true, &[bad]), ip("10.0.0.1"), "{bad}");
        }
        assert_eq!(key(true, &["192.0.2.1", "192.0.2.2"]), ip("10.0.0.1"));
    }

    #[test]
    fn ipv6_is_grouped_by_64_bits_and_mapped_ipv4_is_not() {
        let key = |text| client_key(false, &HeaderMap::new(), Some(ip(text)));
        assert_eq!(key("2001:db8:1:2:aaaa::1"), key("2001:db8:1:2:ffff::9"));
        assert_ne!(key("2001:db8:1:2::1"), key("2001:db8:1:3::1"));
        assert_eq!(key("::ffff:192.0.2.1"), ip("192.0.2.1"));
        assert_ne!(key("::ffff:192.0.2.1"), key("::ffff:192.0.2.2"));
    }

    #[test]
    fn burst_of_three_then_one_token_every_six_minutes() {
        let limiter = ClientLimiter::new();
        let client = ip("192.0.2.1");
        for _ in 0..3 {
            assert_eq!(limiter.check(client), Ok(()));
        }
        let wait = limiter.check(client).unwrap_err();
        assert!((355..=360).contains(&wait), "{wait}");
        assert_eq!(limiter.check(ip("192.0.2.2")), Ok(()));
    }
}
