//! Document du graphe, source du schéma `Graph` de `docs/api/openapi.yaml` (ADR 0010) : les
//! `///` des types et des champs y sont publiés.
//!
//! Les champs sont publics : ce module est le contrat de données, sans invariant propre.
//! Les invariants (unicité des `id`, absence de lien orphelin, ordre) sont garantis par
//! [`super::analyze`], seul producteur d'un [`Graph`].

use std::num::NonZeroU32;

use serde::Serialize;
use time::OffsetDateTime;
use utoipa::ToSchema;
use utoipa::openapi::schema::{Object, Type};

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

// Forme sérialisée de `Status`, pour le contrat seulement.
#[derive(ToSchema)]
#[expect(dead_code, reason = "décrit le contrat, jamais construit")]
struct NodeStatus {
    #[schema(inline)]
    status: NodeStatusName,
    /// Cause du statut. Toujours présent si `status` n'est pas `analyzed`,
    /// absent sinon. Liste ouverte : un client affiche une valeur inconnue avec
    /// un texte générique.
    /// Avec `failed` : `invalid_reference` ; `repository_not_found` (dépôt
    /// inaccessible : inexistant, privé ou interne, sans distinction) ;
    /// `ref_not_found` (dépôt public, `@ref` introuvable) ; `file_not_found`
    /// (dépôt public et commit trouvé, fichier absent : le workflow, ou
    /// `action.yml` et `action.yaml`) ; `access_denied` (GitHub refuse la
    /// lecture, `403` hors quota ; ne dit pas si le dépôt existe) ;
    /// `unreadable`, `parse_error`, `file_too_large`.
    /// Avec `not_analyzed` : `depth_limit`, `request_limit`, `timeout`,
    /// `quota_exhausted`, `not_followed` (image de conteneur, jamais lue par
    /// conception : ce n'est pas un manque).
    #[schema(nullable = false)]
    reason: Option<String>,
}

#[derive(ToSchema)]
#[schema(rename_all = "snake_case")]
#[expect(dead_code, reason = "décrit le contrat, jamais construit")]
enum NodeStatusName {
    Analyzed,
    NotAnalyzed,
    Failed,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
pub struct Version {
    /// Le `@ref` déclaré. Pour une référence relative d'un fichier lu à un
    /// `@ref` (`./` d'un job, `$/`), le `@ref` de ce fichier, afin que `@v4`
    /// et `@v5` restent distincts. Absent pour un point d'entrée et ce qui
    /// s'y résout.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(nullable = false)]
    pub requested: Option<String>,
    /// SHA du commit lu ; absent si non résolu
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(nullable = false)]
    pub resolved: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
pub struct Node {
    /// Opaque, unique dans le document. Dérivé de l'identité du nœud (ADR 0003),
    /// donc identique d'une analyse à l'autre tant que ce nœud existe, y compris
    /// si le commit a changé. Ne dépend ni de l'ordre ni de la présence d'autres nœuds.
    pub id: String,
    /// Liste ouverte. V1 : `workflow`, `action`, `container-image`, `unknown`
    #[schema(value_type = String)]
    pub kind: NodeKind,
    /// Libellé issu du dépôt analysé, texte non fiable. Pour un nœud `unknown`
    /// (et une image), la déclaration telle qu'écrite.
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(nullable = false, examples("example-org/shared"))]
    pub namespace: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(nullable = false, examples(".github/workflows/build.yml"))]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(nullable = false, format = "uri")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(nullable = false)]
    pub version: Option<Version>,
    pub entrypoint: bool,
    #[serde(flatten)]
    #[schema(value_type = NodeStatus)]
    pub status: Status,
    // Absents de `Graph::edges` (ADR 0003).
    /// Liens sortants uniques de ce nœud absents de `edges`, à cause de la
    /// borne de nœuds (la cible n'a pas de nœud) ou de liens. Présent seulement
    /// s'il y en a, donc sur un nœud `analyzed` ; absent sinon. 1000 signifie
    /// « 1000 ou plus ». Exact même quand `summary.omitted.edges` est plafonné.
    #[serde(rename = "omittedEdges", skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<u32>, nullable = false, minimum = 1, maximum = 1000)]
    pub omitted_edges: Option<NonZeroU32>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
pub struct Occurrence {
    #[schema(examples("jobs.build.steps[2]"))]
    pub location: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
pub struct Edge {
    /// Dérivé de (`from`, `to`, `kind`), stable comme `Node.id`
    pub id: String,
    /// `id` d'un nœud de `nodes`, toujours présent
    pub from: String,
    /// `id` d'un nœud de `nodes`, toujours présent
    pub to: String,
    /// Liste ouverte. V1 : `calls`, `uses`
    #[schema(value_type = String)]
    pub kind: EdgeKind,
    /// Cible déduite par hypothèse (ADR 0003)
    pub assumed: bool,
    #[schema(inline, max_items = 20)]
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

/// Un code, sans texte lisible ; le front écrit les messages (ADR 0008)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    /// Liste ouverte : `invalid_reference`, `repository_not_found`, `ref_not_found`,
    /// `file_not_found`, `access_denied`, `unreadable`, `parse_error`,
    /// `file_too_large`, `depth_limit`, `node_limit`, `edge_limit`, `request_limit`,
    /// `entrypoint_limit`, `issue_limit`, `timeout`, `quota_exhausted`.
    #[schema(value_type = String)]
    pub code: IssueCode,
    /// Nœud concerné, s'il y en a un
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(nullable = false)]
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

/// Éléments détectés mais absents de `nodes` ou `edges` à cause d'une borne
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, ToSchema)]
pub struct Omitted {
    /// Workflows listés dans le dépôt, sans nœud
    pub entrypoints: u32,
    /// Dépendances uniques sans nœud ; 1000 signifie « 1000 ou plus »
    #[schema(maximum = 1000)]
    pub dependencies: u32,
    /// Liens uniques absents, y compris ceux dont une extrémité n'a pas de nœud ; 1000 signifie « 1000 ou plus »
    #[schema(maximum = 1000)]
    pub edges: u32,
}

/// Compteurs calculés par le serveur, indépendants du plafond de `issues`
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, ToSchema)]
pub struct Summary {
    /// Nœuds avec `entrypoint` vrai
    pub workflows: u32,
    /// Dépendances uniques : nœuds avec `entrypoint` faux. Un nœud appelé
    /// plusieurs fois compte une fois ; `@v4` et `@v5` comptent pour deux ;
    /// un workflow du dépôt appelé localement reste un point d'entrée et
    /// n'est pas compté ici.
    pub dependencies: u32,
    /// Éléments connus mais non analysés : nœuds `failed`, plus nœuds
    /// `not_analyzed` dont `reason` n'est pas `not_followed`, plus
    /// `omitted.entrypoints` et `omitted.dependencies`. Si `truncated` est
    /// vrai, c'est un minimum : un fichier non lu peut cacher d'autres
    /// références.
    pub missing: u32,
    #[schema(inline)]
    pub omitted: Omitted,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
#[schema(as = Source)]
pub struct SourceInfo {
    /// Valeur V1 : `github`
    pub provider: String,
    #[schema(examples("example-org/example-repo"))]
    pub name: String,
    #[schema(format = "uri")]
    pub url: String,
    /// Nom de la branche par défaut, texte non fiable
    #[schema(examples("main"))]
    pub branch: String,
    /// Commit analysé de la branche par défaut
    pub revision: String,
}

fn schema_version() -> Object {
    Object::builder()
        .schema_type(Type::Integer)
        .enum_values(Some([1]))
        .build()
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Graph {
    #[schema(schema_with = schema_version)]
    pub schema_version: u8,
    pub source: SourceInfo,
    #[serde(with = "time::serde::rfc3339")]
    pub generated_at: OffsetDateTime,
    /// Vrai si une borne, le délai ou le quota a interrompu le parcours
    pub truncated: bool,
    /// Causes de la coupure, vide si et seulement si `truncated` est faux.
    /// Plusieurs causes peuvent se cumuler. Liste ouverte : `quota_exhausted`,
    /// `timeout`, `depth_limit`, `node_limit`, `edge_limit`, `entrypoint_limit`,
    /// `request_limit`. Indépendant du plafond de `issues`. `issue_limit` n'en fait pas partie : ce plafond ne retire rien du graphe.
    #[schema(value_type = BTreeSet<String>)]
    pub truncation_causes: Vec<TruncationCause>,
    /// Toujours présent si `truncationCauses` contient `quota_exhausted`
    /// (GitHub, ou 60 s à défaut d'échéance), absent sinon : date à partir
    /// de laquelle réessayer.
    #[serde(
        skip_serializing_if = "Option::is_none",
        with = "time::serde::rfc3339::option"
    )]
    #[schema(nullable = false)]
    pub quota_reset_at: Option<OffsetDateTime>,
    pub summary: Summary,
    /// Ordre garanti : parcours en largeur depuis les points d'entrée. Les
    /// points d'entrée viennent d'abord, par `path` croissant ; les nœuds de
    /// chaque niveau suivent l'ordre de première découverte, les cibles d'un
    /// même nœud étant visitées par `namespace`, `path` puis `version.requested`
    /// croissants. Un nœud atteint par deux chemins garde sa première place.
    #[schema(max_items = 300)]
    pub nodes: Vec<Node>,
    /// Aucun lien orphelin : `from` et `to` désignent toujours un nœud de `nodes`.
    /// Un lien dont une extrémité n'a pas de nœud (borne de nœuds) ou qui dépasse
    /// 1 000 est omis, compté dans `summary.omitted.edges` et signalé sur son
    /// nœud d'origine (`Node.omittedEdges`). Trié par position
    /// de `from` puis de `to` dans `nodes`.
    #[schema(max_items = 1000)]
    pub edges: Vec<Edge>,
    /// Détail des problèmes, plafonné : ne pas s'en servir pour compter ni
    /// pour déterminer le statut d'un nœud (`summary`, `Node.reason`).
    #[schema(max_items = 100)]
    pub issues: Vec<Issue>,
}
