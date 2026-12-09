//! Domaine : modèle de graphe indépendant du fournisseur et parcours en largeur
//! ([ADR 0003](../../../docs/adr/0003-modele-de-graphe.md)).
//!
//! Ce module ne connaît ni Axum ni GitHub. Il parcourt un [`Source`] : l'implémentation
//! GitHub est dans `crate::github`.

mod explore;
mod id;
mod model;

use std::future::Future;
use std::time::Instant;

use time::OffsetDateTime;

pub use explore::analyze;
pub use model::{
    Edge, EdgeKind, FailureReason, Graph, Issue, IssueCode, Node, NodeKind, Occurrence, Omitted,
    SkipReason, SourceInfo, Status, Summary, TruncationCause, Version,
};

/// Bornes du parcours (ADR 0005). Les requêtes réseau sont comptées par la [`Source`].
#[derive(Clone, Debug)]
pub struct Limits {
    /// Profondeur depuis un point d'entrée (les points d'entrée sont à 0).
    pub max_depth: usize,
    pub max_nodes: usize,
    pub max_edges: usize,
    pub max_entrypoints: usize,
    /// Échéance de l'analyse, vérifiée avant chaque lecture.
    pub deadline: Option<Instant>,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            max_depth: 10,
            max_nodes: 300,
            max_edges: 1_000,
            max_entrypoints: 100,
            deadline: None,
        }
    }
}

/// Identité et description d'un nœud avant lecture.
///
/// L'identité (ADR 0003) est (fournisseur, type, espace de noms, chemin, version demandée),
/// ou le texte déclaré pour une image et un nœud inconnu. `revision` n'en fait pas partie.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Spec {
    pub kind: NodeKind,
    /// Libellé de repli tant que la lecture n'a pas fourni le vrai nom.
    pub name: String,
    pub namespace: Option<String>,
    pub path: Option<String>,
    /// `@ref` déclaré, ou hérité du fichier qui déclare.
    pub requested: Option<String>,
    /// Texte déclaré, pour `container-image` et `unknown`.
    pub declared: Option<String>,
    pub url: Option<String>,
    /// Commit imposé par le fichier qui déclare (`./`, `$/`) ; sert à lire, pas à identifier.
    pub revision: Option<String>,
}

impl Spec {
    pub(crate) fn id(&self, provider: &str) -> String {
        id::node_id(&[
            Some(provider),
            Some(self.kind.as_str()),
            self.namespace.as_deref(),
            self.path.as_deref(),
            self.requested.as_deref(),
            self.declared.as_deref(),
        ])
    }

    /// Clé de visite des cibles d'un nœud : `namespace`, `path`, `version.requested` (ADR 0003).
    pub(crate) fn sort_key(&self) -> (Option<&str>, Option<&str>, Option<&str>, Option<&str>) {
        (
            self.namespace.as_deref(),
            self.path.as_deref(),
            self.requested.as_deref(),
            self.declared.as_deref(),
        )
    }
}

/// Dépendance déclarée dans un fichier lu.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Reference {
    pub spec: Spec,
    pub edge: EdgeKind,
    /// Emplacement de la déclaration, par exemple `jobs.build.steps[2]`.
    pub location: String,
    pub assumed: bool,
}

/// Arrêt global de la lecture : plus aucun nœud ne sera lu.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    RequestLimit,
    Timeout,
    QuotaExhausted { reset_at: OffsetDateTime },
}

/// Résultat de la lecture d'un nœud.
#[derive(Debug)]
pub enum Read {
    Analyzed {
        /// Commit réellement lu.
        resolved: Option<String>,
        /// Nom lu dans le fichier, à défaut le libellé de repli est conservé.
        name: Option<String>,
        references: Vec<Reference>,
    },
    Failed {
        reason: FailureReason,
        resolved: Option<String>,
    },
    Stopped(Stop),
    /// Le service ne peut plus s'authentifier auprès du fournisseur : l'analyse échoue en
    /// [`AnalysisError::Provider`], sans graphe, même si des fichiers ont été lus (ADR 0004).
    Aborted,
}

/// Analyse sans graphe : erreurs de la réponse `4xx`/`5xx` du contrat.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AnalysisError {
    /// Dépôt inexistant ou privé.
    RepositoryNotFound,
    /// Le fournisseur refuse la lecture du dépôt analysé.
    AccessDenied,
    NoWorkflows,
    /// Quota atteint avant tout contenu de workflow racine.
    QuotaExhausted {
        reset_at: OffsetDateTime,
    },
    /// Aucun workflow racine reçu avant l'échéance.
    Timeout,
    /// Réponse inattendue du fournisseur, ou identifiants du service refusés.
    Provider,
}

impl std::fmt::Display for AnalysisError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::RepositoryNotFound => "repository not found",
            Self::AccessDenied => "provider access denied",
            Self::NoWorkflows => "no workflows",
            Self::QuotaExhausted { .. } => "provider quota exhausted",
            Self::Timeout => "analysis timeout",
            Self::Provider => "provider error",
        })
    }
}

impl std::error::Error for AnalysisError {}

/// Ce que `open` rend : le dépôt analysé et ses points d'entrée.
#[derive(Debug)]
pub struct Opened {
    pub source: SourceInfo,
    /// Tous les points d'entrée listés ; le domaine trie et applique la borne.
    pub entrypoints: Vec<Spec>,
}

/// Accès à un fournisseur (seul l'accès réseau est derrière un trait, ADR 0003).
pub trait Source: Send {
    fn provider(&self) -> &'static str;

    fn open(&mut self) -> impl Future<Output = Result<Opened, AnalysisError>> + Send;

    /// Lit un nœud (jamais une image ni un nœud inconnu).
    fn read(&mut self, spec: &Spec) -> impl Future<Output = Read> + Send;
}
