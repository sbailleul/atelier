//! Document du graphe, tel que décrit par le contrat (`docs/api/openapi.yaml`, schéma `Graph`).
//!
//! Les champs sont publics : ce module est le contrat de données, sans invariant propre.
//! Les invariants (unicité des `id`, absence de lien orphelin, ordre) sont garantis par
//! [`super::analyze`], seul producteur d'un [`Graph`].

use std::num::NonZeroU32;

use serde::Serialize;
use time::OffsetDateTime;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum NodeKind {
    Workflow,
    Action,
    ContainerImage,
    Unknown,
}

impl NodeKind {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            Self::Workflow => "workflow",
            Self::Action => "action",
            Self::ContainerImage => "container-image",
            Self::Unknown => "unknown",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EdgeKind {
    /// Appel d'un workflow réutilisable (`jobs.<id>.uses`).
    Calls,
    /// Utilisation d'une action ou d'une image (`steps[*].uses`).
    Uses,
}

impl EdgeKind {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            Self::Calls => "calls",
            Self::Uses => "uses",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FailureReason {
    InvalidReference,
    /// Dépôt inaccessible : inexistant, privé ou interne, sans distinction.
    RepositoryNotFound,
    /// Dépôt public, version demandée introuvable.
    RefNotFound,
    /// Dépôt public et commit trouvé, fichier absent.
    FileNotFound,
    /// Lecture refusée par le fournisseur ; ne dit pas si la cible existe.
    AccessDenied,
    Unreadable,
    ParseError,
    FileTooLarge,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SkipReason {
    DepthLimit,
    RequestLimit,
    Timeout,
    QuotaExhausted,
    /// Image de conteneur : jamais lue par conception, ce n'est pas un manque.
    NotFollowed,
}

/// `status` et `reason` du contrat, aplatis dans le nœud.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", content = "reason", rename_all = "snake_case")]
pub enum Status {
    Analyzed,
    NotAnalyzed(SkipReason),
    Failed(FailureReason),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Version {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requested: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Node {
    pub id: String,
    pub kind: NodeKind,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub namespace: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<Version>,
    pub entrypoint: bool,
    #[serde(flatten)]
    pub status: Status,
    /// Liens sortants uniques absents de [`Graph::edges`] à cause d'une borne ; 1 000
    /// signifie « 1 000 ou plus » (ADR 0003).
    #[serde(rename = "omittedEdges", skip_serializing_if = "Option::is_none")]
    pub omitted_edges: Option<NonZeroU32>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Occurrence {
    pub location: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Edge {
    pub id: String,
    pub from: String,
    pub to: String,
    pub kind: EdgeKind,
    pub assumed: bool,
    pub occurrences: Vec<Occurrence>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum IssueCode {
    InvalidReference,
    RepositoryNotFound,
    RefNotFound,
    FileNotFound,
    AccessDenied,
    Unreadable,
    ParseError,
    FileTooLarge,
    DepthLimit,
    NodeLimit,
    EdgeLimit,
    RequestLimit,
    EntrypointLimit,
    IssueLimit,
    Timeout,
    QuotaExhausted,
}

impl From<FailureReason> for IssueCode {
    fn from(reason: FailureReason) -> Self {
        match reason {
            FailureReason::InvalidReference => Self::InvalidReference,
            FailureReason::RepositoryNotFound => Self::RepositoryNotFound,
            FailureReason::RefNotFound => Self::RefNotFound,
            FailureReason::FileNotFound => Self::FileNotFound,
            FailureReason::AccessDenied => Self::AccessDenied,
            FailureReason::Unreadable => Self::Unreadable,
            FailureReason::ParseError => Self::ParseError,
            FailureReason::FileTooLarge => Self::FileTooLarge,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub code: IssueCode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node_id: Option<String>,
}

/// Bornes atteintes. L'ordre de déclaration fixe l'ordre de sérialisation.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TruncationCause {
    QuotaExhausted,
    Timeout,
    DepthLimit,
    NodeLimit,
    EdgeLimit,
    EntrypointLimit,
    RequestLimit,
}

impl TruncationCause {
    pub(crate) const fn issue_code(self) -> IssueCode {
        match self {
            Self::QuotaExhausted => IssueCode::QuotaExhausted,
            Self::Timeout => IssueCode::Timeout,
            Self::DepthLimit => IssueCode::DepthLimit,
            Self::NodeLimit => IssueCode::NodeLimit,
            Self::EdgeLimit => IssueCode::EdgeLimit,
            Self::EntrypointLimit => IssueCode::EntrypointLimit,
            Self::RequestLimit => IssueCode::RequestLimit,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Omitted {
    pub entrypoints: u32,
    pub dependencies: u32,
    pub edges: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Summary {
    pub workflows: u32,
    pub dependencies: u32,
    pub missing: u32,
    pub omitted: Omitted,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SourceInfo {
    pub provider: String,
    pub name: String,
    pub url: String,
    pub branch: String,
    pub revision: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Graph {
    pub schema_version: u8,
    pub source: SourceInfo,
    #[serde(with = "time::serde::rfc3339")]
    pub generated_at: OffsetDateTime,
    pub truncated: bool,
    pub truncation_causes: Vec<TruncationCause>,
    #[serde(
        skip_serializing_if = "Option::is_none",
        with = "time::serde::rfc3339::option"
    )]
    pub quota_reset_at: Option<OffsetDateTime>,
    pub summary: Summary,
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
    pub issues: Vec<Issue>,
}
