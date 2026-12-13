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
/// Marge ajoutée au temps de reconstitution de la rafale avant d'oublier un client.
const FORGET_MARGIN: Duration = Duration::from_secs(2 * 60);
const CLIENT_IP_HEADER: &str = "x-client-ip";
/// `maxLength` de `X-Client-IP` au contrat.
const MAX_HEADER_LEN: usize = 45;

/// Un jeton par client sur un quota donné : les analyses (10 par heure, rafale de 3) et les
/// lectures d'instantané qui demandent GitHub (30 par heure, rafale de 10), chacune avec son
/// propre compteur.
pub(super) struct ClientLimiter {
    clients: Cache<IpAddr, Arc<DefaultDirectRateLimiter>>,
    quota: Quota,
}

impl ClientLimiter {
    pub(super) fn new() -> Self {
        Self::with_quota(PER_HOUR, BURST)
    }

    /// `per_hour` jetons par heure, `burst` disponibles d'emblée.
    pub(super) fn with_quota(per_hour: NonZeroU32, burst: NonZeroU32) -> Self {
        // Une fois la rafale reconstituée, oublier le client ne change rien.
        let refill = Duration::from_secs(3600) / per_hour.get() * burst.get();
        Self {
            clients: Cache::builder()
                .max_capacity(MAX_CLIENTS)
                // LRU : avec la politique par défaut, un nouveau client pourrait ne pas être
                // retenu quand le cache est plein, et n'être jamais limité.
                .eviction_policy(EvictionPolicy::lru())
                .time_to_idle(refill + FORGET_MARGIN)
                .build(),
            quota: Quota::per_hour(per_hour).allow_burst(burst),
        }
    }

    /// Consomme un jeton, ou rend le nombre de secondes avant le prochain.
    pub(super) fn check(&self, client: IpAddr) -> Result<(), u64> {
        let quota = self.quota;
        let limiter = self
            .clients
            .get_with(client, || Arc::new(RateLimiter::direct(quota)));
        limiter.check().map_err(|not_until| {
            let wait = not_until.wait_time_from(DefaultClock::default().now());
            (wait.as_secs() + u64::from(wait.subsec_nanos() > 0)).max(1)
        })
    }
}

/// Un jour, la fenêtre des plafonds de création.
const DAY: Duration = Duration::from_secs(24 * 60 * 60);
/// Liens par client et par 24 h.
const LINKS_PER_DAY: u32 = 20;
/// Un jeton par Kio : 5 Mio par client et par 24 h.
const TOKEN_BYTES: usize = 1024;
const TOKENS_PER_DAY: u32 = 5 * 1024;

/// Compteurs d'un client pour `POST /api/snapshots`, distincts de ceux des analyses.
struct Creations {
    /// 10 par heure, rafale de 3.
    short: DefaultDirectRateLimiter,
    /// 20 liens par 24 h.
    links: DefaultDirectRateLimiter,
    /// 5 Mio par 24 h, un jeton par Kio.
    bytes: DefaultDirectRateLimiter,
}

/// Un quota de `n` jetons par 24 h, tous disponibles au départ.
fn per_day(n: u32) -> Quota {
    let burst = NonZeroU32::new(n).unwrap_or(NonZeroU32::MIN);
    // Une période non nulle : `n` est une constante positive. Le repli ne sert pas.
    Quota::with_period(DAY / burst.get()).map_or_else(
        || Quota::per_hour(NonZeroU32::MIN),
        |quota| quota.allow_burst(burst),
    )
}

/// Plafonds de création d'un lien par client
/// ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md), « Limites contre l'abus »).
/// Les compteurs sont en mémoire, oubliés après 24 h d'inactivité et au redémarrage.
pub(super) struct CreationLimiter {
    clients: Cache<IpAddr, Arc<Creations>>,
    /// Court terme : un champ pour que les tests puissent le desserrer.
    short: Quota,
}

impl CreationLimiter {
    pub(super) fn new() -> Self {
        Self::with_short(Quota::per_hour(PER_HOUR).allow_burst(BURST))
    }

    fn with_short(short: Quota) -> Self {
        Self {
            clients: Cache::builder()
                .max_capacity(MAX_CLIENTS)
                // LRU, comme pour les analyses : un nouveau client doit toujours être suivi.
                .eviction_policy(EvictionPolicy::lru())
                .time_to_idle(DAY)
                .build(),
            short,
        }
    }

    /// Consomme un lien et `bytes` octets (arrondis au Kio supérieur), ou rend le nombre de
    /// secondes avant que le client puisse réessayer : **la plus longue** des attentes des
    /// compteurs qui refusent, pour qu'un nouvel essai à l'échéance annoncée ne soit pas refusé
    /// par un autre compteur.
    ///
    /// Les trois compteurs sont toujours interrogés : un compteur qui refuse ne consomme rien,
    /// mais ceux qui acceptent gardent ce qu'ils ont pris, même si un autre refuse. Une demande
    /// refusée est donc comptée contre les plafonds de 24 h du client qui insiste avant
    /// l'échéance annoncée ; elle ne coûte rien aux autres clients.
    pub(super) fn check(&self, client: IpAddr, bytes: usize) -> Result<(), u64> {
        let counters = self.clients.get_with(client, || {
            Arc::new(Creations {
                short: RateLimiter::direct(self.short),
                links: RateLimiter::direct(per_day(LINKS_PER_DAY)),
                bytes: RateLimiter::direct(per_day(TOKENS_PER_DAY)),
            })
        });
        let now = DefaultClock::default().now();
        let seconds = |wait: Duration| (wait.as_secs() + u64::from(wait.subsec_nanos() > 0)).max(1);
        let tokens = u32::try_from(bytes.div_ceil(TOKEN_BYTES))
            .ok()
            .and_then(NonZeroU32::new)
            .unwrap_or(NonZeroU32::MIN);
        let waits = [
            counters
                .short
                .check()
                .err()
                .map(|not_until| seconds(not_until.wait_time_from(now))),
            counters
                .links
                .check()
                .err()
                .map(|not_until| seconds(not_until.wait_time_from(now))),
            match counters.bytes.check_n(tokens) {
                Ok(Ok(())) => None,
                Ok(Err(not_until)) => Some(seconds(not_until.wait_time_from(now))),
                // Plus que le plafond d'une journée à lui seul : jamais admis.
                Err(_) => Some(DAY.as_secs()),
            },
        ];
        waits.into_iter().flatten().max().map_or(Ok(()), Err)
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
    fn reads_have_their_own_counter_of_ten_then_one_every_two_minutes() {
        let limiter =
            ClientLimiter::with_quota(NonZeroU32::new(30).unwrap(), NonZeroU32::new(10).unwrap());
        let client = ip("192.0.2.1");
        for _ in 0..10 {
            assert_eq!(limiter.check(client), Ok(()));
        }
        let wait = limiter.check(client).unwrap_err();
        assert!((115..=120).contains(&wait), "{wait}");
        assert_eq!(limiter.check(ip("192.0.2.2")), Ok(()));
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

    const KIB: usize = 1024;
    const MIB: usize = 1024 * KIB;

    /// Court terme desserré, pour éprouver les plafonds de 24 h seuls.
    fn loose_short() -> CreationLimiter {
        CreationLimiter::with_short(Quota::per_second(NonZeroU32::MAX))
    }

    #[test]
    fn creations_allow_a_burst_of_three_then_one_every_six_minutes() {
        let limiter = CreationLimiter::new();
        let client = ip("192.0.2.1");
        for _ in 0..3 {
            assert_eq!(limiter.check(client, KIB), Ok(()));
        }
        let wait = limiter.check(client, KIB).unwrap_err();
        assert!((355..=360).contains(&wait), "{wait}");
        assert_eq!(limiter.check(ip("192.0.2.2"), KIB), Ok(()), "autre client");
    }

    #[test]
    fn creations_are_capped_at_twenty_links_a_day() {
        let limiter = loose_short();
        let client = ip("192.0.2.1");
        for _ in 0..20 {
            assert_eq!(limiter.check(client, KIB), Ok(()));
        }
        // Un jeton toutes les 72 minutes.
        let wait = limiter.check(client, KIB).unwrap_err();
        assert!((4_319..=4_320).contains(&wait), "{wait}");
        assert_eq!(limiter.check(ip("192.0.2.2"), KIB), Ok(()));
    }

    #[test]
    fn creations_are_capped_at_five_mebibytes_a_day() {
        let limiter = loose_short();
        let client = ip("192.0.2.1");
        assert_eq!(limiter.check(client, 2 * MIB), Ok(()));
        assert_eq!(limiter.check(client, 2 * MIB), Ok(()));
        // 1 Mio reste : 2 Mio de plus est refusé, et ne consomme rien.
        let wait = limiter.check(client, 2 * MIB).unwrap_err();
        assert!((1..=86_400).contains(&wait), "{wait}");
        assert_eq!(limiter.check(client, MIB), Ok(()));
        assert!(limiter.check(client, 1).is_err(), "plus rien");
    }

    #[test]
    fn a_size_is_rounded_up_to_the_next_kibibyte_and_never_counts_for_zero() {
        let limiter = loose_short();
        let client = ip("192.0.2.1");
        // 5 120 jetons : 5 119 pour le premier, un pour l'octet seul, puis plus rien.
        assert_eq!(limiter.check(client, 5 * MIB - KIB), Ok(()));
        assert_eq!(limiter.check(client, 1), Ok(()), "un octet coûte un Kio");
        assert!(limiter.check(client, KIB + 1).is_err(), "deux Kio");
        assert!(
            limiter.check(client, 0).is_err(),
            "vide : un jeton tout de même"
        );
    }

    #[test]
    fn the_longest_wait_is_returned_when_several_counters_refuse() {
        let client = ip("192.0.2.1");
        let twenty = NonZeroU32::new(20).unwrap();
        // Court terme vidé en même temps que les 20 liens du jour.
        let drained = |short: Quota| {
            let limiter = CreationLimiter::with_short(short);
            for _ in 0..20 {
                assert_eq!(limiter.check(client, KIB), Ok(()));
            }
            limiter
        };

        // Court terme : un jeton toutes les 6 minutes, les liens toutes les 72 minutes.
        let limiter = drained(Quota::per_hour(PER_HOUR).allow_burst(twenty));
        let wait = limiter.check(client, KIB).unwrap_err();
        assert!((4_319..=4_320).contains(&wait), "les liens : {wait}");

        // Court terme : un jeton toutes les deux heures, plus long que les liens.
        let two_hours = Quota::with_period(Duration::from_secs(7_200)).unwrap();
        let limiter = drained(two_hours.allow_burst(twenty));
        let wait = limiter.check(client, KIB).unwrap_err();
        assert!((7_199..=7_200).contains(&wait), "le court terme : {wait}");

        // Seul le court terme refuse : son attente, et non plus.
        let limiter = CreationLimiter::new();
        for _ in 0..3 {
            assert_eq!(limiter.check(client, KIB), Ok(()));
        }
        let wait = limiter.check(client, KIB).unwrap_err();
        assert!((355..=360).contains(&wait), "{wait}");
    }

    #[test]
    fn a_size_above_the_daily_cap_is_never_admitted() {
        let limiter = loose_short();
        assert_eq!(limiter.check(ip("192.0.2.1"), 6 * MIB), Err(86_400));
    }
}
