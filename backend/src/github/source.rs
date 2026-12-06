//! [`GithubSource`] : les quatre opérations de l'ADR 0004 (dépôt, ref vers SHA, liste des
//! workflows, contenu d'un fichier) derrière [`Repository`], et la lecture des nœuds.

use std::collections::HashMap;
use std::future::Future;

use time::OffsetDateTime;

use super::name::{RepoName, truncate_chars, valid_path};
use super::reference::{Origin, PROVIDER_URL, blob_url, resolve};
use super::yaml::{self, Parsed};
use crate::graph::{
    AnalysisError, FailureReason, NodeKind, Opened, Read, Reference, Source, SourceInfo, Spec, Stop,
};

/// Taille maximale d'un fichier lu (ADR 0005).
pub const MAX_FILE_BYTES: usize = 512 * 1024;
/// Requêtes GitHub par analyse (ADR 0005).
pub const MAX_REQUESTS: u32 = 200;
const MAX_NAME: usize = 200;
const WORKFLOWS_DIR: &str = ".github/workflows";

/// Échec d'un appel à GitHub, déjà classé par l'implémentation réseau.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ApiError {
    /// Inexistant, ou privé (même réponse, ADR 0004).
    NotFound,
    /// Corps au-delà de la taille maximale demandée.
    TooLarge,
    /// Délai, refus autre que le quota, réponse inattendue : la référence devient `failed`.
    Unreadable,
    /// Quota ou limite secondaire : plus aucun appel jusqu'à `reset_at`.
    QuotaExhausted { reset_at: OffsetDateTime },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RepoInfo {
    pub default_branch: String,
}

/// Les quatre requêtes de l'ADR 0004. L'implémentation vérifie la visibilité dans
/// [`Repository::repository`] et rend [`ApiError::NotFound`] pour un dépôt privé ; elle ne
/// suit aucune URL renvoyée par l'API.
pub trait Repository: Send + Sync {
    fn repository(
        &self,
        repo: &RepoName,
    ) -> impl Future<Output = Result<RepoInfo, ApiError>> + Send;

    /// SHA du commit désigné par `git_ref` (branche, tag ou SHA).
    fn resolve_ref(
        &self,
        repo: &RepoName,
        git_ref: &str,
    ) -> impl Future<Output = Result<String, ApiError>> + Send;

    /// Noms des entrées de `.github/workflows` au commit donné.
    fn list_workflows(
        &self,
        repo: &RepoName,
        commit: &str,
    ) -> impl Future<Output = Result<Vec<String>, ApiError>> + Send;

    fn read_file(
        &self,
        repo: &RepoName,
        commit: &str,
        path: &str,
        max_bytes: usize,
    ) -> impl Future<Output = Result<Vec<u8>, ApiError>> + Send;
}

/// Raison d'abandon d'une lecture.
enum Fail {
    Failed(FailureReason),
    Stop(Stop),
}

impl From<ApiError> for Fail {
    fn from(error: ApiError) -> Self {
        match error {
            ApiError::NotFound => Self::Failed(FailureReason::NotFound),
            ApiError::TooLarge => Self::Failed(FailureReason::FileTooLarge),
            ApiError::Unreadable => Self::Failed(FailureReason::Unreadable),
            ApiError::QuotaExhausted { reset_at } => Self::Stop(Stop::QuotaExhausted { reset_at }),
        }
    }
}

pub struct GithubSource<R> {
    api: R,
    root: RepoName,
    max_requests: u32,
    requests: u32,
    root_commit: String,
    /// Dépôts déjà vérifiés pendant cette analyse (`Err` : refus définitif).
    visibility: HashMap<String, Result<(), FailureReason>>,
    /// (dépôt, ref) déjà résolus pendant cette analyse.
    commits: HashMap<(String, String), Result<String, FailureReason>>,
}

impl<R: Repository> GithubSource<R> {
    #[must_use]
    pub fn new(api: R, root: RepoName) -> Self {
        Self::with_request_limit(api, root, MAX_REQUESTS)
    }

    #[must_use]
    pub fn with_request_limit(api: R, root: RepoName, max_requests: u32) -> Self {
        Self {
            api,
            root,
            max_requests,
            requests: 0,
            root_commit: String::new(),
            visibility: HashMap::new(),
            commits: HashMap::new(),
        }
    }

    /// Réserve une requête ; fausse si la borne est atteinte.
    fn take_request(&mut self) -> Result<(), Fail> {
        if self.requests >= self.max_requests {
            return Err(Fail::Stop(Stop::RequestLimit));
        }
        self.requests += 1;
        Ok(())
    }

    async fn ensure_public(&mut self, repo: &RepoName) -> Result<(), Fail> {
        let key = repo.full();
        if let Some(known) = self.visibility.get(&key) {
            return known.map_err(Fail::Failed);
        }
        self.take_request()?;
        match self.api.repository(repo).await {
            Ok(_) => {
                self.visibility.insert(key, Ok(()));
                Ok(())
            }
            Err(error) => {
                let fail = Fail::from(error);
                if let Fail::Failed(reason) = fail {
                    self.visibility.insert(key, Err(reason));
                }
                Err(fail)
            }
        }
    }

    async fn commit_of(&mut self, repo: &RepoName, spec: &Spec) -> Result<String, Fail> {
        if let Some(commit) = &spec.revision {
            return Ok(commit.clone());
        }
        let Some(git_ref) = spec.requested.as_deref() else {
            return Err(Fail::Failed(FailureReason::Unreadable));
        };
        let key = (repo.full(), git_ref.to_owned());
        if let Some(known) = self.commits.get(&key) {
            return known.clone().map_err(Fail::Failed);
        }
        self.take_request()?;
        match self.api.resolve_ref(repo, git_ref).await {
            Ok(sha) => {
                self.commits.insert(key, Ok(sha.clone()));
                Ok(sha)
            }
            Err(error) => {
                let fail = Fail::from(error);
                if let Fail::Failed(reason) = fail {
                    self.commits.insert(key, Err(reason));
                }
                Err(fail)
            }
        }
    }

    /// Lit `path` ; pour une action, `action.yml` puis `action.yaml`.
    async fn fetch(&mut self, repo: &RepoName, commit: &str, spec: &Spec) -> Result<Parsed, Fail> {
        let path = spec.path.as_deref().unwrap_or("");
        let candidates: Vec<String> = match spec.kind {
            NodeKind::Workflow => vec![path.to_owned()],
            NodeKind::Action => ["action.yml", "action.yaml"]
                .iter()
                .map(|file| {
                    if path.is_empty() {
                        (*file).to_owned()
                    } else {
                        format!("{path}/{file}")
                    }
                })
                .collect(),
            NodeKind::ContainerImage | NodeKind::Unknown => {
                return Err(Fail::Failed(FailureReason::InvalidReference));
            }
        };
        let last = candidates.len() - 1;
        for (index, file) in candidates.iter().enumerate() {
            self.take_request()?;
            match self.api.read_file(repo, commit, file, MAX_FILE_BYTES).await {
                Ok(bytes) => {
                    let parsed = match spec.kind {
                        NodeKind::Workflow => yaml::workflow(&bytes),
                        _ => yaml::action(&bytes),
                    };
                    return parsed.map_err(|_| Fail::Failed(FailureReason::ParseError));
                }
                Err(ApiError::NotFound) if index < last => {}
                Err(error) => return Err(error.into()),
            }
        }
        Err(Fail::Failed(FailureReason::NotFound))
    }

    async fn read_node(&mut self, spec: &Spec) -> Result<(String, Parsed), (Fail, Option<String>)> {
        let Some(repo) = spec.namespace.as_deref().and_then(RepoName::parse) else {
            return Err((Fail::Failed(FailureReason::InvalidReference), None));
        };
        self.ensure_public(&repo).await.map_err(|f| (f, None))?;
        let commit = self.commit_of(&repo, spec).await.map_err(|f| (f, None))?;
        match self.fetch(&repo, &commit, spec).await {
            Ok(parsed) => Ok((commit, parsed)),
            Err(fail) => Err((fail, Some(commit))),
        }
    }

    fn references(&self, spec: &Spec, commit: &str, parsed: &Parsed) -> Vec<Reference> {
        let Some(namespace) = spec.namespace.as_deref() else {
            return Vec::new();
        };
        let origin = Origin {
            namespace,
            requested: spec.requested.as_deref(),
            commit,
            root: &self.root,
            root_commit: &self.root_commit,
        };
        parsed
            .declarations
            .iter()
            .map(|d| {
                let mut reference = resolve(&d.uses, d.level, &origin);
                reference.location = d.location.clone();
                reference
            })
            .collect()
    }
}

impl<R: Repository> Source for GithubSource<R> {
    fn provider(&self) -> &'static str {
        "github"
    }

    async fn open(&mut self) -> Result<Opened, AnalysisError> {
        fn error(e: ApiError) -> AnalysisError {
            match e {
                ApiError::NotFound => AnalysisError::RepositoryNotFound,
                ApiError::QuotaExhausted { reset_at } => AnalysisError::QuotaExhausted { reset_at },
                ApiError::TooLarge | ApiError::Unreadable => AnalysisError::Provider,
            }
        }
        let stop = |s: Fail| match s {
            Fail::Stop(Stop::QuotaExhausted { reset_at }) => {
                AnalysisError::QuotaExhausted { reset_at }
            }
            Fail::Stop(_) | Fail::Failed(_) => AnalysisError::Provider,
        };

        let root = self.root.clone();
        self.take_request().map_err(stop)?;
        let info = self.api.repository(&root).await.map_err(error)?;
        self.visibility.insert(root.full(), Ok(()));
        self.take_request().map_err(stop)?;
        let commit = self
            .api
            .resolve_ref(&root, &info.default_branch)
            .await
            .map_err(error)?;
        self.take_request().map_err(stop)?;
        let names = match self.api.list_workflows(&root, &commit).await {
            Ok(names) => names,
            // Pas de dossier de workflows : aucun point d'entrée.
            Err(ApiError::NotFound) => Vec::new(),
            Err(e) => return Err(error(e)),
        };
        self.root_commit.clone_from(&commit);

        let namespace = root.full();
        let entrypoints = names
            .iter()
            .filter(|n| n.ends_with(".yml") || n.ends_with(".yaml"))
            .map(|n| format!("{WORKFLOWS_DIR}/{n}"))
            .filter(|path| valid_path(path))
            .map(|path| Spec {
                kind: NodeKind::Workflow,
                name: path.rsplit('/').next().unwrap_or(&path).to_owned(),
                namespace: Some(namespace.clone()),
                url: Some(blob_url(&namespace, &commit, &path)),
                path: Some(path),
                requested: None,
                declared: None,
                revision: Some(commit.clone()),
            })
            .collect();

        Ok(Opened {
            source: SourceInfo {
                provider: "github".to_owned(),
                url: format!("{PROVIDER_URL}/{namespace}"),
                name: namespace,
                branch: truncate_chars(&info.default_branch, MAX_NAME),
                revision: commit,
            },
            entrypoints,
        })
    }

    async fn read(&mut self, spec: &Spec) -> Read {
        match self.read_node(spec).await {
            Ok((commit, parsed)) => {
                let references = self.references(spec, &commit, &parsed);
                Read::Analyzed {
                    resolved: Some(commit),
                    name: parsed.name.map(|n| truncate_chars(&n, MAX_NAME)),
                    references,
                }
            }
            Err((Fail::Failed(reason), resolved)) => Read::Failed { reason, resolved },
            Err((Fail::Stop(stop), _)) => Read::Stopped(stop),
        }
    }
}
