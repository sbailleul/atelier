//! Réglages du service, et variables d'environnement qui les fixent : le seul endroit où elles
//! sont lues ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md), « Configuration »).

use std::ffi::OsString;
use std::fmt;
use std::path::PathBuf;
use std::time::Duration;

use crate::server::ConnectionLimits;
use crate::snapshot::DEFAULT_MAX_TOTAL_MIB;

const TRUST_CLIENT_IP_HEADER: &str = "TRUST_CLIENT_IP_HEADER";
const SNAPSHOT_DIR: &str = "SNAPSHOT_DIR";
const SNAPSHOT_MAX_TOTAL_MIB: &str = "SNAPSHOT_MAX_TOTAL_MIB";
const HEADER_TIMEOUT_SECS: &str = "HEADER_TIMEOUT_SECS";
const MAX_CONNECTIONS: &str = "MAX_CONNECTIONS";

/// Stockage des instantanés. Sa présence active le partage.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SnapshotConfig {
    /// Dossier des instantanés. Il doit exister et accepter une écriture.
    pub dir: PathBuf,
    /// Volume total, en Mio.
    pub max_total_mib: u64,
}

impl SnapshotConfig {
    #[must_use]
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self {
            dir: dir.into(),
            max_total_mib: DEFAULT_MAX_TOTAL_MIB,
        }
    }
}

/// Vérification que les dépôts d'un instantané sont toujours publics, à la lecture
/// ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md)). Les valeurs par défaut sont
/// celles de l'ADR ; elles ne se règlent pas par l'environnement.
#[derive(Clone, Debug)]
pub struct VerificationConfig {
    /// Durée d'un constat par dépôt : le délai d'exposition annoncé.
    pub ttl: Duration,
    /// Lectures par client et par heure qui exigent GitHub.
    pub reads_per_hour: u32,
    /// Rafale de ces lectures.
    pub reads_burst: u32,
    /// Appels de vérification par heure, tous clients.
    pub calls_per_hour: u32,
    /// Rafale de ces appels.
    pub calls_burst: u32,
    /// Vérifications simultanées.
    pub concurrent: usize,
    /// Durée d'une vérification.
    pub timeout: Duration,
}

impl Default for VerificationConfig {
    fn default() -> Self {
        Self {
            ttl: Duration::from_secs(15 * 60),
            reads_per_hour: 30,
            reads_burst: 10,
            calls_per_hour: 1_000,
            calls_burst: 200,
            concurrent: 4,
            timeout: Duration::from_secs(20),
        }
    }
}

/// Réglages de la route. Les valeurs par défaut sont celles de l'ADR 0005.
#[derive(Clone, Debug)]
pub struct Config {
    /// Se fier à `X-Client-IP` : suppose le back injoignable depuis Internet.
    pub trust_client_ip: bool,
    /// Échéance du parcours et du client : un graphe partiel est rendu proprement.
    pub deadline: Duration,
    /// Délai de secours, au-delà duquel la réponse est `analysis_timeout` sans graphe.
    pub backstop: Duration,
    /// Durée d'un résultat en cache, depuis la fin de l'analyse.
    pub results_ttl: Duration,
    /// Temps laissé au client pour envoyer le corps.
    pub body_timeout: Duration,
    /// Stockage des instantanés. Absent : le partage est désactivé (aucun `analysisId`,
    /// création en `analysis_expired`, lecture en `snapshot_not_found`).
    pub snapshots: Option<SnapshotConfig>,
    /// Durée d'une analyse en attente de partage, depuis sa fin.
    pub reserve_ttl: Duration,
    /// Intervalle de la purge des instantanés échus (ADR 0009 : toutes les heures).
    pub purge_period: Duration,
    /// Vérification de visibilité à la lecture d'un instantané.
    pub verification: VerificationConfig,
    /// Bornes des connexions entrantes, appliquées par [`crate::serve`].
    pub connections: ConnectionLimits,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            trust_client_ip: false,
            deadline: Duration::from_secs(29),
            backstop: Duration::from_secs(30),
            results_ttl: Duration::from_secs(5 * 60),
            body_timeout: Duration::from_secs(5),
            snapshots: None,
            reserve_ttl: Duration::from_secs(60 * 60),
            purge_period: Duration::from_secs(60 * 60),
            verification: VerificationConfig::default(),
            connections: ConnectionLimits::default(),
        }
    }
}

/// Une variable d'environnement a une valeur inutilisable : le démarrage échoue.
#[derive(Debug, PartialEq, Eq)]
pub enum ConfigError {
    /// `SNAPSHOT_MAX_TOTAL_MIB` n'est pas un entier strictement positif.
    InvalidTotal,
    /// La variable n'est pas un entier strictement positif.
    NotPositive(&'static str),
    /// Une variable n'est pas du texte valide.
    NotUnicode(&'static str),
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidTotal => {
                write!(f, "{SNAPSHOT_MAX_TOTAL_MIB} must be a whole number above 0")
            }
            Self::NotPositive(name) => write!(f, "{name} must be a whole number above 0"),
            Self::NotUnicode(name) => write!(f, "{name} is not valid text"),
        }
    }
}

impl std::error::Error for ConfigError {}

impl Config {
    /// Lit l'environnement du processus.
    ///
    /// # Errors
    /// Valeur invalide ([`ConfigError`]).
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_vars(|name| std::env::var_os(name))
    }

    /// Comme [`Config::from_env`], avec la fonction qui lit une variable (tests).
    ///
    /// # Errors
    /// Valeur invalide ([`ConfigError`]).
    pub fn from_vars(get: impl Fn(&str) -> Option<OsString>) -> Result<Self, ConfigError> {
        let trust_client_ip = get(TRUST_CLIENT_IP_HEADER).is_some_and(|v| v == "true");
        let max_total_mib = match non_empty(&get, SNAPSHOT_MAX_TOTAL_MIB) {
            None => DEFAULT_MAX_TOTAL_MIB,
            Some(text) => text
                .to_str()
                .ok_or(ConfigError::NotUnicode(SNAPSHOT_MAX_TOTAL_MIB))?
                .parse::<u64>()
                .ok()
                .filter(|&mib| mib > 0)
                .ok_or(ConfigError::InvalidTotal)?,
        };
        let defaults = ConnectionLimits::default();
        let connections = ConnectionLimits {
            header_timeout: positive(&get, HEADER_TIMEOUT_SECS)?
                .map_or(defaults.header_timeout, Duration::from_secs),
            max_connections: positive(&get, MAX_CONNECTIONS)?
                .map_or(Ok(defaults.max_connections), usize::try_from)
                .map_err(|_| ConfigError::NotPositive(MAX_CONNECTIONS))?,
        };
        Ok(Self {
            trust_client_ip,
            snapshots: snapshot_dir(&get).map(|dir| SnapshotConfig { dir, max_total_mib }),
            connections,
            ..Self::default()
        })
    }

    /// Le partage est configuré.
    #[must_use]
    pub fn sharing(&self) -> bool {
        self.snapshots.is_some()
    }
}

/// `SNAPSHOT_DIR`, que le service et les commandes de l'exploitant lisent de la même façon.
/// Vide équivaut à absente : Compose passe une variable vide quand elle n'est pas définie.
#[must_use]
pub fn snapshot_dir_from_env() -> Option<PathBuf> {
    snapshot_dir(&|name| std::env::var_os(name))
}

fn snapshot_dir(get: &impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    non_empty(get, SNAPSHOT_DIR).map(PathBuf::from)
}

/// Entier strictement positif, ou `None` si la variable est absente ou vide.
fn positive(
    get: &impl Fn(&str) -> Option<OsString>,
    name: &'static str,
) -> Result<Option<u64>, ConfigError> {
    non_empty(get, name)
        .map(|text| {
            text.to_str()
                .ok_or(ConfigError::NotUnicode(name))?
                .parse::<u64>()
                .ok()
                .filter(|&value| value > 0)
                .ok_or(ConfigError::NotPositive(name))
        })
        .transpose()
}

fn non_empty(get: &impl Fn(&str) -> Option<OsString>, name: &str) -> Option<OsString> {
    get(name).filter(|value| !value.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(vars: &[(&str, &str)]) -> Result<Config, ConfigError> {
        Config::from_vars(|name| {
            vars.iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| OsString::from(value))
        })
    }

    #[test]
    fn without_a_directory_sharing_is_off() {
        let config = parsed(&[]).unwrap();
        assert!(!config.sharing());
        assert!(config.snapshots.is_none());
        assert!(!config.trust_client_ip);
        // Vide : comme absente.
        assert!(!parsed(&[("SNAPSHOT_DIR", "")]).unwrap().sharing());
    }

    #[test]
    fn a_directory_turns_sharing_on_with_one_gibibyte_by_default() {
        let config = parsed(&[("SNAPSHOT_DIR", "/data/snapshots")]).unwrap();
        assert!(config.sharing());
        assert_eq!(
            config.snapshots,
            Some(SnapshotConfig {
                dir: PathBuf::from("/data/snapshots"),
                max_total_mib: 1024
            })
        );
    }

    #[test]
    fn the_total_comes_from_the_environment() {
        let config = parsed(&[("SNAPSHOT_DIR", "/d"), ("SNAPSHOT_MAX_TOTAL_MIB", "64")]).unwrap();
        assert_eq!(config.snapshots.unwrap().max_total_mib, 64);
        let empty = self::parsed(&[("SNAPSHOT_DIR", "/d"), ("SNAPSHOT_MAX_TOTAL_MIB", "")]);
        assert_eq!(empty.unwrap().snapshots.unwrap().max_total_mib, 1024);
    }

    #[test]
    fn an_invalid_total_fails_even_without_a_directory() {
        for bad in [
            "0",
            "-1",
            "1.5",
            "abc",
            " 5",
            "5 ",
            "99999999999999999999999",
        ] {
            assert_eq!(
                parsed(&[("SNAPSHOT_MAX_TOTAL_MIB", bad)]).unwrap_err(),
                ConfigError::InvalidTotal,
                "{bad:?}"
            );
        }
    }

    #[test]
    fn the_client_address_header_is_trusted_only_for_true() {
        let trusts = |value| {
            parsed(&[("TRUST_CLIENT_IP_HEADER", value)])
                .unwrap()
                .trust_client_ip
        };
        assert!(trusts("true"));
        assert!(!trusts("false"));
        assert!(!trusts("1"));
    }

    #[test]
    fn connection_limits_have_defaults_and_come_from_the_environment() {
        let defaults = parsed(&[]).unwrap().connections;
        assert_eq!(defaults, ConnectionLimits::default());
        assert_eq!(defaults.header_timeout, Duration::from_secs(10));
        assert_eq!(defaults.max_connections, 1024);
        let set = parsed(&[("HEADER_TIMEOUT_SECS", "3"), ("MAX_CONNECTIONS", "50")]).unwrap();
        assert_eq!(set.connections.header_timeout, Duration::from_secs(3));
        assert_eq!(set.connections.max_connections, 50);
        // Vide : comme absente.
        let empty = parsed(&[("HEADER_TIMEOUT_SECS", ""), ("MAX_CONNECTIONS", "")]).unwrap();
        assert_eq!(empty.connections, ConnectionLimits::default());
    }

    #[test]
    fn invalid_connection_limits_fail_the_startup() {
        for name in ["HEADER_TIMEOUT_SECS", "MAX_CONNECTIONS"] {
            for bad in ["0", "-1", "1.5", "abc", " 5", "99999999999999999999999"] {
                assert!(
                    matches!(parsed(&[(name, bad)]), Err(ConfigError::NotPositive(n)) if n == name),
                    "{name}={bad:?}"
                );
            }
        }
    }
}
