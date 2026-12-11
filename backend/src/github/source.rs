//! [`GithubSource`] : les quatre opérations de l'ADR 0004 (dépôt, ref vers SHA, liste des
//! workflows, contenu d'un fichier) derrière [`Repository`], et la lecture des nœuds.

use std::collections::HashMap;
use std::future::Future;

use time::OffsetDateTime;

use super::name::{RepoName, truncate_chars};
use super::reference::{Origin, PROVIDER_URL, blob_url, resolve};
use super::url::encode_path;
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
    /// Absent ; pour un dépôt : inexistant, privé ou interne (même réponse, ADR 0004).
    NotFound,
    /// Corps au-delà de la taille maximale demandée.
    TooLarge,
    /// Délai de la requête, réponse inattendue : la référence devient `failed`.
    Unreadable,
    /// `403` sans aucun indice de quota : la référence devient `failed`.
    AccessDenied,
    /// `401`, ou pause qui le suit : concerne le jeton du service, pas le dépôt. L'analyse
    /// entière échoue.
    Unauthorized,
    /// Quota ou limite secondaire : plus aucun appel jusqu'à `reset_at`.
    QuotaExhausted { reset_at: OffsetDateTime },
    /// L'échéance de l'analyse est atteinte : plus aucune lecture.
    DeadlineExceeded,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RepoInfo {
    /// Identifiant numérique GitHub : il survit à un renommage, pas à une recréation.
    pub id: u64,
    /// `full_name` rendu par GitHub : forme canonique, nouveau nom d'un dépôt renommé.
    pub name: RepoName,
    pub default_branch: String,
}

/// Dépôt que l'analyse a constaté public
/// ([ADR 0009](../../../docs/adr/0009-instantanes-partageables.md)).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PublicRepository {
    /// Nom canonique, celui qui sert aux lectures.
    pub name: RepoName,
    pub id: u64,
}

/// Réponse de [`Repository::repository`] : les redirections suivies comptent dans la borne
/// de requêtes, que la lecture réussisse ou non.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RepositoryReply {
    pub redirects: u8,
    pub result: Result<RepoInfo, ApiError>,
}

/// Les quatre requêtes de l'ADR 0004. L'implémentation vérifie la visibilité dans
/// [`Repository::repository`] et rend [`ApiError::NotFound`] pour un dépôt privé ; elle ne
/// suit aucune URL renvoyée par l'API.
pub trait Repository: Send + Sync {
    fn repository(&self, repo: &RepoName) -> impl Future<Output = RepositoryReply> + Send;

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

/// Étape de la lecture d'une référence : la cause d'un échec en découle (ADR 0004).
#[derive(Clone, Copy)]
enum Step {
    Repository,
    Ref,
    File,
}

/// Raison d'abandon d'une lecture.
enum Fail {
    Failed(FailureReason),
    Stop(Stop),
    /// Plus aucun graphe à rendre.
    Abort,
}

impl Fail {
    fn at(step: Step, error: ApiError) -> Self {
        let reason = match error {
            ApiError::NotFound => match step {
                Step::Repository => FailureReason::RepositoryNotFound,
                Step::Ref => FailureReason::RefNotFound,
                Step::File => FailureReason::FileNotFound,
            },
            ApiError::TooLarge => match step {
                Step::File => FailureReason::FileTooLarge,
                // Réponse inattendue : il n'est pas encore question d'un fichier.
                Step::Repository | Step::Ref => FailureReason::Unreadable,
            },
            ApiError::Unreadable => FailureReason::Unreadable,
            ApiError::AccessDenied => FailureReason::AccessDenied,
            ApiError::Unauthorized => return Self::Abort,
            ApiError::QuotaExhausted { reset_at } => {
                return Self::Stop(Stop::QuotaExhausted { reset_at });
            }
            ApiError::DeadlineExceeded => return Self::Stop(Stop::Timeout),
        };
        Self::Failed(reason)
    }
}

pub struct GithubSource<R> {
    api: R,
    root: RepoName,
    max_requests: u32,
    requests: u32,
    root_commit: String,
    /// Dépôts déjà vérifiés pendant cette analyse, avec leur nom canonique
    /// (`Err` : refus définitif).
    visibility: HashMap<String, Result<RepoName, FailureReason>>,
    /// (dépôt, ref) déjà résolus pendant cette analyse.
    commits: HashMap<(String, String), Result<String, FailureReason>>,
    /// Au plus un par requête `GET /repos`, donc borné par `max_requests`.
    public: Vec<PublicRepository>,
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
            public: Vec::new(),
        }
    }

    /// Dépôts constatés publics, un par identifiant, dans l'ordre de découverte : le dépôt
    /// analysé et les dépôts référencés, que la suite de leur lecture ait réussi ou non.
    #[must_use]
    pub fn into_public_repositories(self) -> Vec<PublicRepository> {
        self.public
    }

    /// Réserve une requête ; fausse si la borne est atteinte.
    fn take_request(&mut self) -> Result<(), Fail> {
        if self.requests >= self.max_requests {
            return Err(Fail::Stop(Stop::RequestLimit));
        }
        self.requests += 1;
        Ok(())
    }

    /// `GET /repos`, redirections comprises dans le compte.
    async fn query_repository(&mut self, repo: &RepoName) -> Result<RepoInfo, ApiError> {
        let reply = self.api.repository(repo).await;
        self.requests = self.requests.saturating_add(u32::from(reply.redirects));
        if let Ok(info) = &reply.result
            && !self.public.iter().any(|known| known.id == info.id)
        {
            self.public.push(PublicRepository {
                name: info.name.clone(),
                id: info.id,
            });
        }
        reply.result
    }

    /// Vérifie que le dépôt est public et rend son nom canonique, utilisé pour les lectures.
    async fn ensure_public(&mut self, repo: &RepoName) -> Result<RepoName, Fail> {
        let key = repo.full();
        if let Some(known) = self.visibility.get(&key) {
            return known.clone().map_err(Fail::Failed);
        }
        self.take_request()?;
        match self.query_repository(repo).await {
            Ok(info) => {
                self.visibility.insert(key, Ok(info.name.clone()));
                Ok(info.name)
            }
            Err(error) => {
                let fail = Fail::at(Step::Repository, error);
                if let Fail::Failed(reason) = fail {
                    self.visibility.insert(key, Err(reason));
                }
                Err(fail)
            }
        }
    }

    /// SHA à lire. Une ref est cherchée comme tag puis comme branche : GitHub Actions donne la
    /// priorité au tag, et `commits/{ref}` sans préfixe ne documente pas la sienne.
    /// La forme longue `refs/…` est exigée : `commits/tags/{ref}` répond `422` à un tag annoté
    /// (observé le 2026-12-07 sur `github/codeql-action@v4`).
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
        let result = self.resolve_declared(repo, git_ref).await;
        match &result {
            Ok(sha) => {
                self.commits.insert(key, Ok(sha.clone()));
            }
            Err(Fail::Failed(reason)) => {
                self.commits.insert(key, Err(*reason));
            }
            Err(Fail::Stop(_) | Fail::Abort) => {}
        }
        result
    }

    async fn resolve_declared(&mut self, repo: &RepoName, git_ref: &str) -> Result<String, Fail> {
        let is_sha = git_ref.len() == 40 && git_ref.bytes().all(|b| b.is_ascii_hexdigit());
        // Un SHA ou une forme longue désigne sa cible : résolu tel quel.
        if is_sha || git_ref.starts_with("refs/heads/") || git_ref.starts_with("refs/tags/") {
            self.take_request()?;
            let result = self.api.resolve_ref(repo, git_ref).await;
            return result.map_err(|e| Fail::at(Step::Ref, e));
        }
        self.take_request()?;
        let result = match self
            .api
            .resolve_ref(repo, &format!("refs/tags/{git_ref}"))
            .await
        {
            Err(ApiError::NotFound) => {
                self.take_request()?;
                self.api
                    .resolve_ref(repo, &format!("refs/heads/{git_ref}"))
                    .await
            }
            other => other,
        };
        result.map_err(|e| Fail::at(Step::Ref, e))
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
                    // Revérifié ici même si l'implémentation oublie sa propre borne.
                    if bytes.len() > MAX_FILE_BYTES {
                        return Err(Fail::Failed(FailureReason::FileTooLarge));
                    }
                    let parsed = match spec.kind {
                        NodeKind::Workflow => yaml::workflow(&bytes),
                        _ => yaml::action(&bytes),
                    };
                    return parsed.map_err(|_| Fail::Failed(FailureReason::ParseError));
                }
                Err(ApiError::NotFound) if index < last => {}
                Err(error) => return Err(Fail::at(Step::File, error)),
            }
        }
        Err(Fail::Failed(FailureReason::FileNotFound))
    }

    async fn read_node(&mut self, spec: &Spec) -> Result<(String, Parsed), (Fail, Option<String>)> {
        let Some(repo) = spec.namespace.as_deref().and_then(RepoName::parse) else {
            return Err((Fail::Failed(FailureReason::InvalidReference), None));
        };
        let repo = self.ensure_public(&repo).await.map_err(|f| (f, None))?;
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
                ApiError::AccessDenied => AnalysisError::AccessDenied,
                ApiError::QuotaExhausted { reset_at } => AnalysisError::QuotaExhausted { reset_at },
                ApiError::DeadlineExceeded => AnalysisError::Timeout,
                ApiError::TooLarge | ApiError::Unreadable | ApiError::Unauthorized => {
                    AnalysisError::Provider
                }
            }
        }
        let stop = |s: Fail| match s {
            Fail::Stop(Stop::QuotaExhausted { reset_at }) => {
                AnalysisError::QuotaExhausted { reset_at }
            }
            Fail::Stop(_) | Fail::Failed(_) | Fail::Abort => AnalysisError::Provider,
        };

        let requested = self.root.clone();
        self.take_request().map_err(stop)?;
        let info = self.query_repository(&requested).await.map_err(error)?;
        // Le nom canonique devient l'espace de noms du dépôt analysé.
        let root = info.name;
        self.visibility.insert(requested.full(), Ok(root.clone()));
        self.visibility.insert(root.full(), Ok(root.clone()));
        self.root = root.clone();

        self.take_request().map_err(stop)?;
        let branch_ref = format!("refs/heads/{}", info.default_branch);
        let commit = match self.api.resolve_ref(&root, &branch_ref).await {
            Ok(commit) => commit,
            // Dépôt public sans aucun commit : aucun workflow.
            Err(ApiError::NotFound) => return Err(AnalysisError::NoWorkflows),
            Err(e) => return Err(error(e)),
        };
        self.take_request().map_err(stop)?;
        let names = match self.api.list_workflows(&root, &commit).await {
            Ok(names) => names,
            // Pas de dossier de workflows : aucun point d'entrée.
            Err(ApiError::NotFound) => Vec::new(),
            Err(e) => return Err(error(e)),
        };
        self.root_commit.clone_from(&commit);

        let namespace = root.full();
        // Les noms viennent de la liste de GitHub, pas d'un YAML : tous sont gardés, encodés
        // segment par segment dans les requêtes et les URL (ADR 0004).
        let entrypoints = names
            .iter()
            .filter(|n| (n.ends_with(".yml") || n.ends_with(".yaml")) && !n.contains('/'))
            .filter_map(|n| {
                let path = format!("{WORKFLOWS_DIR}/{n}");
                let url = blob_url(&namespace, &commit, &encode_path(&path)?);
                Some(Spec {
                    kind: NodeKind::Workflow,
                    name: truncate_chars(n, MAX_NAME),
                    namespace: Some(namespace.clone()),
                    url: Some(url),
                    path: Some(path),
                    requested: None,
                    declared: None,
                    revision: Some(commit.clone()),
                })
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
            Err((Fail::Abort, _)) => Read::Aborted,
        }
    }
}
