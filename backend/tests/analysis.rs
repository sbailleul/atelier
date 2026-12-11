//! Analyse de bout en bout (YAML, références, parcours, document) sur un GitHub simulé.
//! Aucun accès réseau : seul `Repository` est remplacé (ADR 0003).

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use backend::github::{ApiError, GithubSource, RepoInfo, RepoName, Repository, RepositoryReply};
use backend::graph::{AnalysisError, Graph, Limits, SkipReason, Status, TruncationCause, analyze};
use serde_json::Value;
use time::OffsetDateTime;

const ROOT: &str = "me/app";

#[derive(Default)]
struct State {
    repos: HashSet<String>,
    refs: HashMap<(String, String), String>,
    files: HashMap<(String, String, String), Vec<u8>>,
    large: HashSet<(String, String)>,
    log: Vec<String>,
    quota_after: Option<usize>,
    read_delay: Duration,
    /// Redirections annoncées par chaque `GET /repos`.
    redirects: u8,
    /// Anciens noms : `GET /repos` rend le nom canonique.
    renamed: HashMap<String, String>,
    /// Rend le fichier même au-delà de la taille demandée.
    ignores_max_bytes: bool,
}

struct Fake {
    salt: String,
    state: Mutex<State>,
}

/// Identifiant factice, stable pour un nom.
fn repo_id(repo: &RepoName) -> u64 {
    repo.full()
        .bytes()
        .fold(0, |id, b| id.wrapping_mul(31).wrapping_add(u64::from(b)))
}

fn reset_at() -> OffsetDateTime {
    OffsetDateTime::from_unix_timestamp(1_800_000_000).unwrap()
}

impl Fake {
    fn new(salt: &str) -> Self {
        let fake = Self {
            salt: salt.to_owned(),
            state: Mutex::default(),
        };
        let sha = format!("{salt}root");
        {
            let mut s = fake.state.lock().unwrap();
            s.repos.insert(ROOT.to_owned());
            s.refs
                .insert((ROOT.to_owned(), "refs/heads/main".to_owned()), sha);
        }
        fake
    }

    fn root_sha(&self) -> String {
        format!("{}root", self.salt)
    }

    fn file(self, ns: &str, sha: &str, path: &str, content: &str) -> Self {
        self.state.lock().unwrap().files.insert(
            (ns.to_owned(), sha.to_owned(), path.to_owned()),
            content.as_bytes().to_vec(),
        );
        self
    }

    /// Workflow du dépôt analysé.
    fn wf(self, file: &str, content: &str) -> Self {
        let sha = self.root_sha();
        self.file(ROOT, &sha, &format!(".github/workflows/{file}"), content)
    }

    /// Fichier du dépôt analysé (action locale).
    fn root_file(self, path: &str, content: &str) -> Self {
        let sha = self.root_sha();
        self.file(ROOT, &sha, path, content)
    }

    /// Fichier d'un dépôt externe à la version `git_ref`.
    fn remote(self, ns: &str, git_ref: &str, path: &str, content: &str) -> Self {
        let sha = format!("{}{ns}@{git_ref}", self.salt);
        {
            let mut s = self.state.lock().unwrap();
            s.repos.insert(ns.to_owned());
            s.refs
                .insert((ns.to_owned(), format!("refs/tags/{git_ref}")), sha.clone());
        }
        self.file(ns, &sha, path, content)
    }

    fn large(self, ns: &str, path: &str) -> Self {
        self.state
            .lock()
            .unwrap()
            .large
            .insert((ns.to_owned(), path.to_owned()));
        self
    }

    fn quota_after(self, calls: usize) -> Self {
        self.state.lock().unwrap().quota_after = Some(calls);
        self
    }

    fn read_delay(self, delay: Duration) -> Self {
        self.state.lock().unwrap().read_delay = delay;
        self
    }

    fn step(&self, what: String) -> Result<(), ApiError> {
        let mut s = self.state.lock().unwrap();
        s.log.push(what);
        match s.quota_after {
            Some(n) if s.log.len() > n => Err(ApiError::QuotaExhausted {
                reset_at: reset_at(),
            }),
            _ => Ok(()),
        }
    }

    fn calls(&self, prefix: &str) -> usize {
        self.state
            .lock()
            .unwrap()
            .log
            .iter()
            .filter(|l| l.starts_with(prefix))
            .count()
    }

    fn total_calls(&self) -> usize {
        self.state.lock().unwrap().log.len()
    }
}

impl Repository for &Fake {
    async fn repository(&self, repo: &RepoName) -> RepositoryReply {
        let result = self
            .step(format!("repository {}", repo.full()))
            .and_then(|()| {
                let s = self.state.lock().unwrap();
                let name = match s.renamed.get(&repo.full()) {
                    Some(canonical) => RepoName::parse(canonical).unwrap(),
                    None => repo.clone(),
                };
                s.repos
                    .contains(&name.full())
                    .then(|| RepoInfo {
                        id: repo_id(&name),
                        name,
                        default_branch: "main".to_owned(),
                    })
                    .ok_or(ApiError::NotFound)
            });
        RepositoryReply {
            redirects: self.state.lock().unwrap().redirects,
            result,
        }
    }

    async fn resolve_ref(&self, repo: &RepoName, git_ref: &str) -> Result<String, ApiError> {
        self.step(format!("resolve {} {git_ref}", repo.full()))?;
        let s = self.state.lock().unwrap();
        s.refs
            .get(&(repo.full(), git_ref.to_owned()))
            .cloned()
            .ok_or(ApiError::NotFound)
    }

    async fn list_workflows(&self, repo: &RepoName, commit: &str) -> Result<Vec<String>, ApiError> {
        self.step(format!("list {}", repo.full()))?;
        let s = self.state.lock().unwrap();
        let mut names: Vec<String> = s
            .files
            .keys()
            .filter(|(ns, sha, _)| *ns == repo.full() && sha == commit)
            .filter_map(|(_, _, path)| path.strip_prefix(".github/workflows/"))
            .filter(|rest| !rest.contains('/'))
            .map(str::to_owned)
            .collect();
        // Ordre volontairement instable d'une exécution à l'autre : le domaine doit trier.
        names.reverse();
        Ok(names)
    }

    async fn read_file(
        &self,
        repo: &RepoName,
        commit: &str,
        path: &str,
        _max_bytes: usize,
    ) -> Result<Vec<u8>, ApiError> {
        self.step(format!("file {} {path}", repo.full()))?;
        let delay = self.state.lock().unwrap().read_delay;
        std::thread::sleep(delay);
        let s = self.state.lock().unwrap();
        if !s.ignores_max_bytes && s.large.contains(&(repo.full(), path.to_owned())) {
            return Err(ApiError::TooLarge);
        }
        s.files
            .get(&(repo.full(), commit.to_owned(), path.to_owned()))
            .cloned()
            .ok_or(ApiError::NotFound)
    }
}

async fn run_with(fake: &Fake, limits: &Limits) -> Result<Graph, AnalysisError> {
    let mut source = GithubSource::new(fake, RepoName::parse(ROOT).unwrap());
    analyze(&mut source, limits, OffsetDateTime::UNIX_EPOCH).await
}

async fn run(fake: &Fake) -> Graph {
    let graph = run_with(fake, &Limits::default()).await.unwrap();
    check_invariants(&graph);
    graph
}

/// Invariants du contrat, vérifiés sur chaque document produit.
fn check_invariants(graph: &Graph) {
    let json = serde_json::to_value(graph).unwrap();
    let ids: HashSet<&str> = graph.nodes.iter().map(|n| n.id.as_str()).collect();
    assert_eq!(ids.len(), graph.nodes.len(), "id de nœud unique");
    let edge_ids: HashSet<&str> = graph.edges.iter().map(|e| e.id.as_str()).collect();
    assert_eq!(edge_ids.len(), graph.edges.len(), "id de lien unique");
    for edge in &graph.edges {
        assert!(
            ids.contains(edge.from.as_str()) && ids.contains(edge.to.as_str()),
            "lien orphelin"
        );
        assert!(!edge.occurrences.is_empty() && edge.occurrences.len() <= 20);
    }
    let position = |id: &str| graph.nodes.iter().position(|n| n.id == id).unwrap();
    let keys: Vec<(usize, usize)> = graph
        .edges
        .iter()
        .map(|e| (position(&e.from), position(&e.to)))
        .collect();
    assert!(
        keys.windows(2).all(|w| w[0] <= w[1]),
        "liens triés par position"
    );
    let entrypoints = graph.nodes.iter().filter(|n| n.entrypoint).count();
    assert_eq!(graph.summary.workflows as usize, entrypoints);
    assert_eq!(
        (graph.summary.workflows + graph.summary.dependencies) as usize,
        graph.nodes.len()
    );
    assert_eq!(graph.truncated, !graph.truncation_causes.is_empty());
    assert_eq!(
        graph.quota_reset_at.is_some(),
        graph
            .truncation_causes
            .contains(&TruncationCause::QuotaExhausted)
    );
    assert!(graph.nodes.len() <= 300 && graph.edges.len() <= 1_000 && graph.issues.len() <= 100);
    let omitting = graph
        .truncation_causes
        .iter()
        .any(|c| matches!(c, TruncationCause::NodeLimit | TruncationCause::EdgeLimit));
    for node in &graph.nodes {
        if let Some(omitted) = node.omitted_edges {
            assert!(omitting && node.status == Status::Analyzed && omitted.get() <= 1_000);
        }
    }
    for node in json["nodes"].as_array().unwrap() {
        assert_eq!(
            node["status"] != "analyzed",
            node.get("reason").is_some(),
            "reason présent si et seulement si status n'est pas analyzed"
        );
    }
}

fn rows(graph: &Graph) -> Vec<String> {
    graph
        .nodes
        .iter()
        .map(|n| format!("{:?} {} {:?}", n.kind, n.name, n.status))
        .collect()
}

fn node<'a>(graph: &'a Graph, name: &str) -> &'a backend::graph::Node {
    graph.nodes.iter().find(|n| n.name == name).unwrap()
}

fn edge_pairs(graph: &Graph) -> Vec<(String, String, &'static str)> {
    let name = |id: &str| {
        graph
            .nodes
            .iter()
            .find(|n| n.id == id)
            .unwrap()
            .name
            .clone()
    };
    graph
        .edges
        .iter()
        .map(|e| {
            (
                name(&e.from),
                name(&e.to),
                if e.kind == backend::graph::EdgeKind::Calls {
                    "calls"
                } else {
                    "uses"
                },
            )
        })
        .collect()
}

const NODE_ACTION: &str = "name: Node action\nruns:\n  using: node24\n  main: index.js\n";

fn s(a: &str, b: &str, c: &'static str) -> (String, String, &'static str) {
    (a.to_owned(), b.to_owned(), c)
}

#[tokio::test]
async fn reusable_workflows_local_and_remote_actions_in_breadth_first_order() {
    let fake = Fake::new("a")
        .wf(
            "ci.yml",
            "name: CI\njobs:\n  call:\n    uses: o/shared/.github/workflows/build.yml@v1\n  lint:\n    steps:\n      - uses: docker://alpine:3\n      - uses: ./.github/actions/setup\n      - uses: actions/checkout@v4\n",
        )
        .root_file(
            ".github/actions/setup/action.yml",
            "name: Setup\nruns:\n  using: composite\n  steps:\n    - uses: o/tool@v2\n",
        )
        .remote(
            "o/shared",
            "v1",
            ".github/workflows/build.yml",
            "jobs:\n  a:\n    uses: ./.github/workflows/inner.yml\n  b:\n    steps:\n      - uses: actions/checkout@v4\n",
        )
        .remote("o/shared", "v1", ".github/workflows/inner.yml", "on: workflow_call\n")
        .remote("actions/checkout", "v4", "action.yml", NODE_ACTION)
        // action.yml absent : repli sur action.yaml
        .remote(
            "o/tool",
            "v2",
            "action.yaml",
            "name: Tool\nruns:\n  using: docker\n  image: docker://ghcr.io/o/tool:1\n",
        );
    let graph = run(&fake).await;

    assert_eq!(
        rows(&graph),
        vec![
            "Workflow CI Analyzed",
            "ContainerImage docker://alpine:3 NotAnalyzed(NotFollowed)",
            "Action Node action Analyzed",
            "Action Setup Analyzed",
            "Workflow build.yml Analyzed",
            "Action Tool Analyzed",
            "Workflow inner.yml Analyzed",
            "ContainerImage docker://ghcr.io/o/tool:1 NotAnalyzed(NotFollowed)",
        ]
    );
    assert_eq!(
        edge_pairs(&graph),
        vec![
            s("CI", "docker://alpine:3", "uses"),
            s("CI", "Node action", "uses"),
            s("CI", "Setup", "uses"),
            s("CI", "build.yml", "calls"),
            s("Setup", "Tool", "uses"),
            s("build.yml", "Node action", "uses"),
            s("build.yml", "inner.yml", "calls"),
            s("Tool", "docker://ghcr.io/o/tool:1", "uses"),
        ]
    );
    assert!(!graph.truncated && graph.issues.is_empty());
    assert_eq!(graph.summary.workflows, 1);
    assert_eq!(graph.summary.dependencies, 7);
    assert_eq!(
        graph.summary.missing, 0,
        "une image non suivie n'est pas un manque"
    );

    assert_eq!(graph.source.name, ROOT);
    assert_eq!(graph.source.branch, "main");
    assert_eq!(graph.source.revision, "aroot");
    let entry = node(&graph, "CI");
    assert!(entry.entrypoint && entry.version.as_ref().unwrap().requested.is_none());
    assert_eq!(entry.path.as_deref(), Some(".github/workflows/ci.yml"));
    // @ref conservé, commit lu exposé
    let checkout = node(&graph, "Node action");
    let version = checkout.version.as_ref().unwrap();
    assert_eq!(version.requested.as_deref(), Some("v4"));
    assert_eq!(version.resolved.as_deref(), Some("aactions/checkout@v4"));
    assert_eq!(checkout.namespace.as_deref(), Some("actions/checkout"));
    assert_eq!(
        checkout.url.as_deref(),
        Some("https://github.com/actions/checkout/tree/v4")
    );
    // le workflow local appelé depuis un fichier lu à @v1 hérite de cette version
    let inner = node(&graph, "inner.yml");
    assert_eq!(
        inner.version.as_ref().unwrap().requested.as_deref(),
        Some("v1")
    );
    assert_eq!(inner.namespace.as_deref(), Some("o/shared"));
    // action locale d'une étape : hypothèse
    let setup_edge = graph
        .edges
        .iter()
        .find(|e| e.to == node(&graph, "Setup").id)
        .unwrap();
    assert!(setup_edge.assumed);
    assert_eq!(setup_edge.occurrences[0].location, "jobs.lint.steps[1]");
    assert!(graph.edges.iter().filter(|e| e.assumed).count() == 1);
    // action.yml puis action.yaml : deux lectures
    assert_eq!(fake.calls("file o/tool action.yml"), 1);
    assert_eq!(fake.calls("file o/tool action.yaml"), 1);
}

#[tokio::test]
async fn local_call_of_an_entrypoint_is_the_same_node_and_cycles_do_not_loop() {
    let fake = Fake::new("a")
        .wf("a.yml", "jobs:\n  x:\n    uses: ./.github/workflows/b.yml\n")
        .wf("b.yml", "jobs:\n  y:\n    uses: ./.github/workflows/a.yml\n  z:\n    uses: ./.github/workflows/b.yml\n");
    let graph = run(&fake).await;
    assert_eq!(
        rows(&graph),
        vec!["Workflow a.yml Analyzed", "Workflow b.yml Analyzed"]
    );
    assert_eq!(
        edge_pairs(&graph),
        vec![
            s("a.yml", "b.yml", "calls"),
            s("b.yml", "a.yml", "calls"),
            s("b.yml", "b.yml", "calls")
        ]
    );
    assert!(graph.nodes.iter().all(|n| n.entrypoint));
    assert_eq!(
        (graph.summary.workflows, graph.summary.dependencies),
        (2, 0)
    );
    assert!(
        !graph.truncated && graph.issues.is_empty(),
        "un cycle n'est pas une erreur"
    );
    assert_eq!(
        fake.calls("file me/app"),
        2,
        "chaque identité est lue une fois"
    );
}

#[tokio::test]
async fn cycle_between_inherited_references_reads_each_file_once() {
    let fake = Fake::new("a")
        .wf(
            "ci.yml",
            "jobs:\n  c:\n    uses: o/s/.github/workflows/a.yml@v1\n",
        )
        .remote(
            "o/s",
            "v1",
            ".github/workflows/a.yml",
            "jobs:\n  j:\n    uses: ./.github/workflows/b.yml\n",
        )
        .remote(
            "o/s",
            "v1",
            ".github/workflows/b.yml",
            "jobs:\n  j:\n    uses: $/.github/workflows/a.yml\n",
        );
    let graph = run(&fake).await;
    assert_eq!(graph.nodes.len(), 3);
    assert_eq!(
        edge_pairs(&graph),
        vec![
            s("ci.yml", "a.yml", "calls"),
            s("a.yml", "b.yml", "calls"),
            s("b.yml", "a.yml", "calls")
        ]
    );
    assert_eq!(fake.calls("file o/s"), 2);
    assert!(!graph.truncated);
}

#[tokio::test]
async fn same_action_at_two_refs_is_two_nodes_and_repeated_calls_are_one_edge() {
    let fake = Fake::new("a")
        .wf(
            "ci.yml",
            "jobs:\n  a:\n    steps:\n      - uses: o/x@v4\n      - uses: o/x@v5\n      - uses: o/x@v4\n",
        )
        .remote("o/x", "v4", "action.yml", NODE_ACTION)
        .remote("o/x", "v5", "action.yml", NODE_ACTION);
    let graph = run(&fake).await;
    assert_eq!(graph.nodes.len(), 3);
    assert_eq!(graph.summary.dependencies, 2);
    assert_eq!(graph.edges.len(), 2);
    let v4 = graph
        .edges
        .iter()
        .find(|e| e.occurrences.len() == 2)
        .unwrap();
    let locations: Vec<_> = v4.occurrences.iter().map(|o| o.location.as_str()).collect();
    assert_eq!(locations, ["jobs.a.steps[0]", "jobs.a.steps[2]"]);
    // l'ordre de découverte suit la version demandée : v4 puis v5
    assert_eq!(
        graph.nodes[1]
            .version
            .as_ref()
            .unwrap()
            .requested
            .as_deref(),
        Some("v4")
    );
    assert_eq!(
        graph.nodes[2]
            .version
            .as_ref()
            .unwrap()
            .requested
            .as_deref(),
        Some("v5")
    );
}

#[tokio::test]
async fn unreadable_missing_oversized_and_invalid_references_do_not_fail_the_graph() {
    let fake = Fake::new("a")
        .wf(
            "ci.yml",
            "jobs:\n  a:\n    steps:\n      - uses: ${{ matrix.action }}\n      - uses: o/missing-ref@nope\n      - uses: o/gone@v1\n      - uses: o/bad@v1\n      - uses: o/big@v1\n      - uses: ../evil@v1\n      - uses: o/old@v9\n  b:\n    uses: o/shared/.github/workflows/absent.yml@v1\n",
        )
        .wf("broken.yml", "jobs: [unclosed")
        .remote("o/gone", "v1", "README.md", "x")
        .remote("o/bad", "v1", "action.yml", "runs: [unclosed")
        .remote("o/big", "v1", "action.yml", "x")
        .large("o/big", "action.yml")
        .remote("o/shared", "v1", "README.md", "x")
        .remote("o/old", "v1", "action.yml", NODE_ACTION);
    let graph = run(&fake).await;

    let status = |name: &str| node(&graph, name).status;
    use backend::graph::FailureReason::{
        FileNotFound, FileTooLarge, InvalidReference, ParseError, RefNotFound,
    };
    assert_eq!(
        status("${{ matrix.action }}"),
        Status::Failed(InvalidReference)
    );
    assert_eq!(status("../evil@v1"), Status::Failed(InvalidReference));
    assert_eq!(
        status("missing-ref"),
        Status::Failed(backend::graph::FailureReason::RepositoryNotFound),
        "dépôt inconnu"
    );
    assert_eq!(
        status("gone"),
        Status::Failed(FileNotFound),
        "action.yml absent"
    );
    assert_eq!(
        status("old"),
        Status::Failed(RefNotFound),
        "ref introuvable"
    );
    assert_eq!(
        status("absent.yml"),
        Status::Failed(FileNotFound),
        "workflow introuvable"
    );
    assert_eq!(status("bad"), Status::Failed(ParseError));
    assert_eq!(status("big"), Status::Failed(FileTooLarge));
    assert_eq!(
        status("broken.yml"),
        Status::Failed(ParseError),
        "un point d'entrée illisible"
    );
    assert_eq!(status("ci.yml"), Status::Analyzed);

    assert!(
        !graph.truncated,
        "un échec de lecture n'est pas une troncature"
    );
    assert_eq!(graph.summary.missing, 9);
    let failed = graph
        .nodes
        .iter()
        .filter(|n| matches!(n.status, Status::Failed(_)))
        .count();
    assert_eq!(graph.issues.len(), failed);
    assert!(graph.issues.iter().all(|i| i.node_id.is_some()));
    // un nœud inconnu garde sa déclaration telle qu'écrite et n'a ni chemin ni URL
    let unknown = node(&graph, "${{ matrix.action }}");
    assert!(unknown.path.is_none() && unknown.url.is_none() && unknown.namespace.is_none());
    // le dépôt n'est jamais appelé pour une référence invalide
    assert_eq!(fake.calls("repository ../"), 0);
}

#[tokio::test]
async fn depth_is_bounded_at_ten() {
    // ci -> n0 -> n1 -> ... -> n11 (workflows d'un dépôt externe, appels locaux)
    let mut fake = Fake::new("a").wf(
        "ci.yml",
        "jobs:\n  c:\n    uses: o/c/.github/workflows/n0.yml@v1\n",
    );
    for i in 0..12 {
        let body = if i < 11 {
            format!(
                "jobs:\n  j:\n    uses: ./.github/workflows/n{}.yml\n",
                i + 1
            )
        } else {
            "on: workflow_call\n".to_owned()
        };
        fake = fake.remote("o/c", "v1", &format!(".github/workflows/n{i}.yml"), &body);
    }
    let graph = run(&fake).await;
    // ci est à la profondeur 0, n9 à 10 : présent mais non lu ; n10 et n11 ne sont pas découverts.
    assert_eq!(graph.nodes.len(), 11);
    assert_eq!(node(&graph, "n8.yml").status, Status::Analyzed);
    assert_eq!(
        node(&graph, "n9.yml").status,
        Status::NotAnalyzed(SkipReason::DepthLimit)
    );
    assert_eq!(graph.truncation_causes, [TruncationCause::DepthLimit]);
    assert_eq!(graph.summary.missing, 1);
    assert_eq!(fake.calls("file o/c"), 9);
}

#[tokio::test]
async fn node_limit_keeps_the_first_targets_in_order_and_counts_the_rest() {
    let uses: String = ["a", "b", "c", "d", "e"]
        .iter()
        .map(|n| format!("      - uses: {n}/x@v1\n"))
        .collect();
    let mut fake = Fake::new("a").wf("ci.yml", &format!("jobs:\n  j:\n    steps:\n{uses}"));
    for n in ["a", "b", "c", "d", "e"] {
        fake = fake.remote(&format!("{n}/x"), "v1", "action.yml", NODE_ACTION);
    }
    let limits = Limits {
        max_nodes: 3,
        ..Limits::default()
    };
    let graph = run_with(&fake, &limits).await.unwrap();
    check_invariants(&graph);
    assert_eq!(graph.nodes.len(), 3);
    assert_eq!(graph.nodes[1].namespace.as_deref(), Some("a/x"));
    assert_eq!(graph.nodes[2].namespace.as_deref(), Some("b/x"));
    assert_eq!(graph.edges.len(), 2);
    assert_eq!(graph.summary.omitted.dependencies, 3);
    assert_eq!(graph.summary.omitted.edges, 3);
    assert_eq!(graph.summary.missing, 3);
    assert_eq!(graph.truncation_causes, [TruncationCause::NodeLimit]);
}

#[tokio::test]
async fn edge_limit_omits_extra_links_and_counts_them() {
    let uses: String = ["a", "b", "c", "d"]
        .iter()
        .map(|n| format!("      - uses: {n}/x@v1\n"))
        .collect();
    let mut fake = Fake::new("a").wf("ci.yml", &format!("jobs:\n  j:\n    steps:\n{uses}"));
    for n in ["a", "b", "c", "d"] {
        fake = fake.remote(&format!("{n}/x"), "v1", "action.yml", NODE_ACTION);
    }
    let limits = Limits {
        max_edges: 2,
        ..Limits::default()
    };
    let graph = run_with(&fake, &limits).await.unwrap();
    check_invariants(&graph);
    assert_eq!(graph.nodes.len(), 5);
    assert_eq!(graph.edges.len(), 2);
    assert_eq!(graph.summary.omitted.edges, 2);
    assert_eq!(graph.summary.omitted.dependencies, 0);
    assert_eq!(graph.truncation_causes, [TruncationCause::EdgeLimit]);
}

fn omitted_edges(graph: &Graph) -> Vec<Option<u32>> {
    graph
        .nodes
        .iter()
        .map(|n| n.omitted_edges.map(std::num::NonZeroU32::get))
        .collect()
}

#[tokio::test]
async fn each_node_counts_its_own_links_omitted_by_the_node_or_edge_limit() {
    // b/x est déclaré deux fois : un seul lien omis
    let steps = "jobs:\n  j:\n    steps:\n      - uses: a/x@v1\n      - uses: b/x@v1\n      - uses: b/x@v1\n";
    let fake = Fake::new("a")
        .wf("a.yml", steps)
        .wf("b.yml", "jobs:\n  j:\n    steps:\n      - uses: a/x@v1\n")
        .wf("c.yml", "on: push\n")
        .remote("a/x", "v1", "action.yml", NODE_ACTION);

    // borne de nœuds : trois points d'entrée et a/x, b/x n'a pas de nœud
    let limits = Limits {
        max_nodes: 4,
        ..Limits::default()
    };
    let graph = run_with(&fake, &limits).await.unwrap();
    check_invariants(&graph);
    assert_eq!(omitted_edges(&graph), [Some(1), None, None, None]);
    assert_eq!(graph.summary.omitted.edges, 1);
    let json = serde_json::to_value(&graph).unwrap();
    assert_eq!(json["nodes"][0]["omittedEdges"], 1);
    assert!(json["nodes"][1].get("omittedEdges").is_none());

    // borne de liens : un seul lien gardé, tous les nœuds présents
    let fake = fake.remote("b/x", "v1", "action.yml", NODE_ACTION);
    let limits = Limits {
        max_edges: 1,
        ..Limits::default()
    };
    let graph = run_with(&fake, &limits).await.unwrap();
    check_invariants(&graph);
    assert_eq!(graph.edges.len(), 1);
    assert_eq!(omitted_edges(&graph), [Some(1), Some(1), None, None, None]);
    assert_eq!(graph.summary.omitted.edges, 2);

    // sans borne atteinte, aucune marque
    assert!(
        run(&fake)
            .await
            .nodes
            .iter()
            .all(|n| n.omitted_edges.is_none())
    );
}

#[tokio::test]
async fn a_node_is_marked_even_past_the_global_cap_of_omitted_links() {
    let uses = |prefix: &str, count: usize| {
        let steps: String = (0..count)
            .map(|i| format!("      - uses: {prefix}/x{i:04}@v1\n"))
            .collect();
        format!("jobs:\n  j:\n    steps:\n{steps}")
    };
    let fake = Fake::new("a")
        .wf("a.yml", &uses("a", 1_005))
        .wf("b.yml", &uses("b", 3));
    let limits = Limits {
        max_nodes: 2,
        ..Limits::default()
    };
    let graph = run_with(&fake, &limits).await.unwrap();
    check_invariants(&graph);
    assert_eq!(graph.summary.omitted.edges, 1_000);
    assert_eq!(omitted_edges(&graph), [Some(1_000), Some(3)]);
}

#[tokio::test]
async fn entrypoint_limit_keeps_the_first_workflows_alphabetically() {
    let fake = Fake::new("a")
        .wf("c.yml", "on: push\n")
        .wf("a.yml", "on: push\n")
        .wf("b.yml", "on: push\n");
    let limits = Limits {
        max_entrypoints: 2,
        ..Limits::default()
    };
    let graph = run_with(&fake, &limits).await.unwrap();
    check_invariants(&graph);
    assert_eq!(
        rows(&graph),
        vec!["Workflow a.yml Analyzed", "Workflow b.yml Analyzed"]
    );
    assert_eq!(graph.summary.omitted.entrypoints, 1);
    assert_eq!(graph.summary.missing, 1);
    assert_eq!(graph.truncation_causes, [TruncationCause::EntrypointLimit]);
}

#[tokio::test]
async fn request_limit_stops_reading_and_marks_remaining_nodes() {
    let fake = Fake::new("a")
        .wf(
            "ci.yml",
            "jobs:\n  j:\n    steps:\n      - uses: a/x@v1\n      - uses: b/x@v1\n",
        )
        .remote("a/x", "v1", "action.yml", NODE_ACTION)
        .remote("b/x", "v1", "action.yml", NODE_ACTION);
    // open : 3 requêtes, ci.yml : 1, a/x : visibilité (5e) puis résolution (6e, refusée)
    let mut source = GithubSource::with_request_limit(&fake, RepoName::parse(ROOT).unwrap(), 5);
    let graph = analyze(&mut source, &Limits::default(), OffsetDateTime::UNIX_EPOCH)
        .await
        .unwrap();
    check_invariants(&graph);
    assert_eq!(graph.truncation_causes, [TruncationCause::RequestLimit]);
    assert_eq!(
        node(&graph, "x").status,
        Status::NotAnalyzed(SkipReason::RequestLimit)
    );
    assert!(
        graph.nodes[1..]
            .iter()
            .all(|n| n.status == Status::NotAnalyzed(SkipReason::RequestLimit))
    );
    assert_eq!(graph.summary.missing, 2);
    assert_eq!(
        fake.total_calls(),
        5,
        "jamais plus de requêtes que la borne"
    );
}

#[tokio::test]
async fn quota_after_a_root_workflow_gives_a_partial_graph_with_reset_time() {
    let fake = Fake::new("a")
        .wf("ci.yml", "jobs:\n  j:\n    steps:\n      - uses: a/x@v1\n")
        .remote("a/x", "v1", "action.yml", NODE_ACTION)
        .quota_after(4); // repository, resolve, list, lecture de ci.yml, puis quota
    let graph = run(&fake).await;
    assert_eq!(graph.truncation_causes, [TruncationCause::QuotaExhausted]);
    assert_eq!(graph.quota_reset_at, Some(reset_at()));
    assert_eq!(graph.nodes[0].status, Status::Analyzed);
    assert_eq!(
        graph.nodes[1].status,
        Status::NotAnalyzed(SkipReason::QuotaExhausted)
    );
    assert_eq!(graph.summary.missing, 1);
    assert_eq!(graph.issues.len(), 1);
}

#[tokio::test]
async fn quota_before_any_root_workflow_is_an_error() {
    for calls in [0, 3] {
        let fake = Fake::new("a").wf("ci.yml", "on: push\n").quota_after(calls);
        assert_eq!(
            run_with(&fake, &Limits::default()).await.unwrap_err(),
            AnalysisError::QuotaExhausted {
                reset_at: reset_at()
            },
            "après {calls} appels"
        );
    }
}

#[tokio::test]
async fn deadline_before_any_root_workflow_is_an_error() {
    let fake = Fake::new("a").wf("ci.yml", "on: push\n");
    let limits = Limits {
        deadline: Some(Instant::now()),
        ..Limits::default()
    };
    assert_eq!(
        run_with(&fake, &limits).await.unwrap_err(),
        AnalysisError::Timeout
    );
}

#[tokio::test]
async fn deadline_after_a_root_workflow_gives_a_partial_graph() {
    let fake = Fake::new("a")
        .wf("ci.yml", "jobs:\n  j:\n    steps:\n      - uses: a/x@v1\n")
        .remote("a/x", "v1", "action.yml", NODE_ACTION)
        .read_delay(Duration::from_millis(80));
    let limits = Limits {
        deadline: Some(Instant::now() + Duration::from_millis(40)),
        ..Limits::default()
    };
    let graph = run_with(&fake, &limits).await.unwrap();
    check_invariants(&graph);
    assert_eq!(graph.truncation_causes, [TruncationCause::Timeout]);
    assert_eq!(graph.nodes[0].status, Status::Analyzed);
    assert_eq!(
        graph.nodes[1].status,
        Status::NotAnalyzed(SkipReason::Timeout)
    );
    assert!(graph.quota_reset_at.is_none());
}

#[tokio::test]
async fn missing_private_or_workflowless_repositories_are_errors() {
    let absent = Fake::new("a");
    absent.state.lock().unwrap().repos.clear();
    assert_eq!(
        run_with(&absent, &Limits::default()).await.unwrap_err(),
        AnalysisError::RepositoryNotFound
    );

    let empty = Fake::new("a");
    assert_eq!(
        run_with(&empty, &Limits::default()).await.unwrap_err(),
        AnalysisError::NoWorkflows
    );

    let not_yaml = Fake::new("a")
        .wf("README.md", "x")
        .root_file(".github/workflows/sub/ci.yml", "x");
    assert_eq!(
        run_with(&not_yaml, &Limits::default()).await.unwrap_err(),
        AnalysisError::NoWorkflows
    );
}

#[tokio::test]
async fn more_than_a_hundred_problems_end_with_issue_limit_and_exact_summary() {
    let uses: String = (0..150)
        .map(|i| format!("      - uses: ${{{{ x{i:03} }}}}\n"))
        .collect();
    let fake = Fake::new("a").wf("ci.yml", &format!("jobs:\n  j:\n    steps:\n{uses}"));
    let graph = run(&fake).await;
    assert_eq!(graph.issues.len(), 100);
    assert_eq!(graph.issues[99].code, backend::graph::IssueCode::IssueLimit);
    assert_eq!(graph.summary.missing, 150);
    assert!(
        !graph.truncated,
        "issue_limit n'est pas une cause de troncature"
    );
}

#[tokio::test]
async fn order_and_ids_depend_only_on_content_not_on_declaration_order_or_commit() {
    let forward = "jobs:\n  j:\n    steps:\n      - uses: a/x@v1\n      - uses: b/x@v1\n      - uses: a/x@v0\n      - uses: c/y/sub@v1\n";
    let reverse = "jobs:\n  j:\n    steps:\n      - uses: c/y/sub@v1\n      - uses: a/x@v0\n      - uses: b/x@v1\n      - uses: a/x@v1\n";
    let build = |salt: &str, body: &str| {
        Fake::new(salt)
            .wf("ci.yml", body)
            .remote("a/x", "v1", "action.yml", NODE_ACTION)
            .remote("a/x", "v0", "action.yml", NODE_ACTION)
            .remote("b/x", "v1", "action.yml", NODE_ACTION)
            .remote("c/y", "v1", "sub/action.yml", NODE_ACTION)
    };
    let first = run(&build("one-", forward)).await;
    let second = run(&build("two-", reverse)).await;

    let ids = |g: &Graph| g.nodes.iter().map(|n| n.id.clone()).collect::<Vec<_>>();
    assert_eq!(
        ids(&first),
        ids(&second),
        "mêmes id, même ordre, commits différents"
    );
    assert_eq!(
        first.edges.iter().map(|e| e.id.clone()).collect::<Vec<_>>(),
        second
            .edges
            .iter()
            .map(|e| e.id.clone())
            .collect::<Vec<_>>()
    );
    let versions = |g: &Graph| {
        g.nodes
            .iter()
            .skip(1)
            .map(|n| {
                format!(
                    "{}@{}",
                    n.namespace.as_deref().unwrap(),
                    n.version.as_ref().unwrap().requested.as_deref().unwrap()
                )
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(versions(&first), ["a/x@v0", "a/x@v1", "b/x@v1", "c/y@v1"]);
    assert_ne!(
        first.nodes[1].version.as_ref().unwrap().resolved,
        second.nodes[1].version.as_ref().unwrap().resolved
    );

    // deux analyses des mêmes fichiers : document identique octet pour octet
    let again = run(&build("one-", forward)).await;
    assert_eq!(
        serde_json::to_string(&first).unwrap(),
        serde_json::to_string(&again).unwrap()
    );
}

#[tokio::test]
async fn json_matches_the_contract_shape() {
    let fake = Fake::new("a")
        .wf(
            "ci.yml",
            "name: CI\njobs:\n  j:\n    steps:\n      - uses: a/x@v1\n      - uses: ${{ y }}\n",
        )
        .remote("a/x", "v1", "action.yml", NODE_ACTION);
    let graph = run(&fake).await;
    let json = serde_json::to_value(&graph).unwrap();

    assert_eq!(json["schemaVersion"], 1);
    assert_eq!(json["generatedAt"], "1970-01-01T00:00:00Z");
    assert_eq!(json["truncated"], false);
    assert_eq!(json["truncationCauses"], Value::Array(vec![]));
    assert!(json.get("quotaResetAt").is_none());
    assert_eq!(json["source"]["provider"], "github");
    assert_eq!(json["source"]["url"], "https://github.com/me/app");
    assert_eq!(json["source"]["revision"], "aroot");
    assert_eq!(
        json["summary"]["omitted"],
        serde_json::json!({"entrypoints": 0, "dependencies": 0, "edges": 0})
    );

    let entry = &json["nodes"][0];
    assert_eq!(entry["kind"], "workflow");
    assert_eq!(entry["status"], "analyzed");
    assert_eq!(entry["entrypoint"], true);
    assert_eq!(entry["version"], serde_json::json!({"resolved": "aroot"}));
    assert!(entry.get("reason").is_none());
    assert_eq!(
        entry["url"],
        "https://github.com/me/app/blob/aroot/.github/workflows/ci.yml"
    );
    let unknown = &json["nodes"][1];
    assert_eq!(unknown["kind"], "unknown");
    assert_eq!(unknown["status"], "failed");
    assert_eq!(unknown["reason"], "invalid_reference");
    let edge = &json["edges"][0];
    assert_eq!(edge["kind"], "uses");
    assert_eq!(edge["assumed"], false);
    assert_eq!(edge["occurrences"][0]["location"], "jobs.j.steps[1]");
    // un code et un nœud, aucun texte (contrat 0.6.0)
    assert_eq!(
        json["issues"][0],
        serde_json::json!({"code": "invalid_reference", "nodeId": unknown["id"]})
    );

    let partial = Fake::new("a")
        .wf("ci.yml", "jobs:\n  j:\n    steps:\n      - uses: a/x@v1\n")
        .quota_after(4);
    let json = serde_json::to_value(run(&partial).await).unwrap();
    assert_eq!(json["truncated"], true);
    assert_eq!(
        json["truncationCauses"],
        serde_json::json!(["quota_exhausted"])
    );
    assert_eq!(json["quotaResetAt"], "2027-01-15T08:00:00Z");
    assert_eq!(json["nodes"][1]["status"], "not_analyzed");
    assert_eq!(json["nodes"][1]["reason"], "quota_exhausted");
}

#[tokio::test]
async fn file_size_is_checked_again_when_the_repository_ignores_the_bound() {
    let huge = format!("name: x\n# {}\n", "a".repeat(512 * 1024));
    let fake = Fake::new("a")
        .wf("ci.yml", "jobs:\n  j:\n    steps:\n      - uses: a/x@v1\n")
        .remote("a/x", "v1", "action.yml", &huge);
    fake.state.lock().unwrap().ignores_max_bytes = true;
    let graph = run(&fake).await;
    assert_eq!(
        graph.nodes[1].status,
        Status::Failed(backend::graph::FailureReason::FileTooLarge)
    );
}

#[tokio::test]
async fn a_branch_is_used_when_no_tag_has_the_name_and_a_tag_wins_otherwise() {
    let fake = Fake::new("a")
        .wf(
            "ci.yml",
            "jobs:\n  j:\n    steps:\n      - uses: a/x@both\n      - uses: a/x@dev\n",
        )
        .remote("a/x", "both", "action.yml", NODE_ACTION);
    {
        let mut s = fake.state.lock().unwrap();
        s.refs.insert(
            ("a/x".into(), "refs/heads/both".into()),
            "branch-both".into(),
        );
        s.refs
            .insert(("a/x".into(), "refs/heads/dev".into()), "branch-dev".into());
    }
    let fake = fake.file("a/x", "branch-dev", "action.yml", NODE_ACTION);
    let graph = run(&fake).await;
    let resolved = |i: usize| graph.nodes[i].version.as_ref().unwrap().resolved.clone();
    assert_eq!(resolved(1).as_deref(), Some("aa/x@both"), "le tag");
    assert_eq!(resolved(2).as_deref(), Some("branch-dev"), "la branche");
    assert_eq!(fake.calls("resolve a/x refs/heads/both"), 0);
}

#[tokio::test]
async fn long_form_refs_are_resolved_as_written() {
    let fake = Fake::new("a").wf(
        "ci.yml",
        "jobs:\n  j:\n    steps:\n      - uses: a/x@refs/heads/dev\n      - uses: a/x@refs/tags/v1\n",
    );
    {
        let mut s = fake.state.lock().unwrap();
        s.repos.insert("a/x".into());
        s.refs
            .insert(("a/x".into(), "refs/heads/dev".into()), "sha-dev".into());
        s.refs
            .insert(("a/x".into(), "refs/tags/v1".into()), "sha-v1".into());
    }
    let fake = fake.file("a/x", "sha-dev", "action.yml", NODE_ACTION).file(
        "a/x",
        "sha-v1",
        "action.yml",
        NODE_ACTION,
    );
    let graph = run(&fake).await;
    assert!(graph.nodes.iter().all(|n| n.status == Status::Analyzed));
    let requested = graph.nodes[1].version.as_ref().unwrap().requested.clone();
    assert_eq!(
        requested.as_deref(),
        Some("refs/heads/dev"),
        "tel que déclaré"
    );
    assert_eq!(fake.calls("resolve a/x"), 2);
}

#[tokio::test]
async fn redirects_count_in_the_request_bound_even_when_the_repository_is_not_found() {
    let fake = Fake::new("a").wf(
        "ci.yml",
        "jobs:\n  j:\n    steps:\n      - uses: a/gone@v1\n      - uses: b/x@v1\n",
    );
    fake.state.lock().unwrap().redirects = 2;
    // open : 3 + 2 redirections, ci.yml : 1, a/gone : 1 + 2 ; plus rien pour b/x
    let mut source = GithubSource::with_request_limit(&fake, RepoName::parse(ROOT).unwrap(), 9);
    let graph = analyze(&mut source, &Limits::default(), OffsetDateTime::UNIX_EPOCH)
        .await
        .unwrap();
    assert_eq!(
        graph.nodes[2].status,
        Status::NotAnalyzed(SkipReason::RequestLimit)
    );
    assert_eq!(fake.calls("repository b/x"), 0);
}

#[tokio::test]
async fn repositories_found_public_are_listed_once_with_their_id() {
    let steps = [
        "a/lib@v1",
        // Ancien nom du même dépôt.
        "a/old-lib@v1",
        // Dépôt public dont la lecture échoue ensuite.
        "b/no-ref@v1",
        // Inexistant ou privé, image et référence illisible : jamais constatés publics.
        "c/private@v1",
        "docker://alpine",
        "${{ x }}",
    ];
    let steps: String = steps.map(|u| format!("      - uses: {u}\n")).concat();
    let fake = Fake::new("a")
        .wf("ci.yml", &format!("jobs:\n  j:\n    steps:\n{steps}"))
        .remote("a/lib", "v1", "action.yml", "runs:\n  using: node24\n");
    {
        let mut s = fake.state.lock().unwrap();
        s.renamed.insert("a/old-lib".to_owned(), "a/lib".to_owned());
        s.repos.insert("b/no-ref".to_owned());
    }
    let mut source = GithubSource::new(&fake, RepoName::parse(ROOT).unwrap());
    analyze(&mut source, &Limits::default(), OffsetDateTime::UNIX_EPOCH)
        .await
        .unwrap();
    let found: Vec<(String, u64)> = source
        .into_public_repositories()
        .into_iter()
        .map(|r| (r.name.full(), r.id))
        .collect();
    let expected = [ROOT, "a/lib", "b/no-ref"]
        .map(|name| (name.to_owned(), repo_id(&RepoName::parse(name).unwrap())));
    assert_eq!(found, expected);
}

#[tokio::test]
async fn a_repository_never_followed_is_not_listed_as_public() {
    let fake = Fake::new("a")
        .wf(
            "ci.yml",
            "jobs:\n  j:\n    steps:\n      - uses: a/lib@v1\n",
        )
        .remote("a/lib", "v1", "action.yml", "runs:\n  using: node24\n");
    let limits = Limits {
        max_depth: 1,
        ..Limits::default()
    };
    let mut source = GithubSource::new(&fake, RepoName::parse(ROOT).unwrap());
    analyze(&mut source, &limits, OffsetDateTime::UNIX_EPOCH)
        .await
        .unwrap();
    let found = source.into_public_repositories();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].name.full(), ROOT);
}
