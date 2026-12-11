//! Taille du document d'un graphe aux bornes (300 nœuds, 1 000 liens), pour la taille
//! maximale d'un instantané (ADR 0009). Données factices, aucun accès réseau.
//!
//! Chiffres : `cargo test --test document_size -- --nocapture`.

use backend::github::{ApiError, GithubSource, RepoInfo, RepoName, Repository, RepositoryReply};
use backend::graph::{Graph, Limits, analyze};
use time::OffsetDateTime;

/// Borne de l'ADR 0009.
const MAX_SNAPSHOT_BYTES: usize = 2 * 1024 * 1024;
const MAX_FILE_BYTES: usize = 512 * 1024;
const SHA: &str = "0123456789abcdef0123456789abcdef01234567";
/// 5 workflows de 200 cibles chacun : 1 000 liens vers 295 nœuds.
const WORKFLOWS: usize = 5;
const TARGETS_PER_WORKFLOW: usize = 200;
const TARGETS: usize = 295;

#[derive(Clone, Copy)]
struct Profile {
    /// Motif répété de l'identifiant du job, tel qu'écrit dans le YAML.
    job_id: &'static str,
    job_id_repeat: usize,
    /// Étapes par lien : autant d'emplacements dans le document.
    occurrences: usize,
    /// Motif répété du nom écrit dans chaque `action.yml`.
    action_name: &'static str,
    action_name_repeat: usize,
}

impl Repository for Profile {
    async fn repository(&self, repo: &RepoName) -> RepositoryReply {
        RepositoryReply {
            redirects: 0,
            result: Ok(RepoInfo {
                id: 1,
                name: repo.clone(),
                default_branch: "main".to_owned(),
            }),
        }
    }

    async fn resolve_ref(&self, _: &RepoName, _: &str) -> Result<String, ApiError> {
        Ok(SHA.to_owned())
    }

    async fn list_workflows(&self, _: &RepoName, _: &str) -> Result<Vec<String>, ApiError> {
        Ok((0..WORKFLOWS)
            .map(|i| format!("pipeline-{i}.yml"))
            .collect())
    }

    async fn read_file(
        &self,
        _: &RepoName,
        _: &str,
        path: &str,
        _: usize,
    ) -> Result<Vec<u8>, ApiError> {
        let Some(index) = path
            .strip_prefix(".github/workflows/pipeline-")
            .and_then(|rest| rest.strip_suffix(".yml"))
            .and_then(|n| n.parse::<usize>().ok())
        else {
            let name = self.action_name.repeat(self.action_name_repeat);
            return Ok(format!("name: \"{name}\"\nruns:\n  using: node24\n").into_bytes());
        };
        let steps: String = (0..TARGETS_PER_WORKFLOW * self.occurrences)
            .map(|step| {
                let target = (index * 59 + step % TARGETS_PER_WORKFLOW) % TARGETS;
                format!("      - uses: example-org/shared/actions/tool-{target:03}@v4\n")
            })
            .collect();
        let job = self.job_id.repeat(self.job_id_repeat);
        let file = format!("jobs:\n  \"{job}\":\n    steps:\n{steps}").into_bytes();
        assert!(file.len() <= MAX_FILE_BYTES, "{}", file.len());
        Ok(file)
    }
}

async fn measure(label: &str, profile: Profile) -> usize {
    let root = RepoName::new("example-org", "example-repo").unwrap();
    let mut source = GithubSource::new(profile, root);
    let graph: Graph = analyze(&mut source, &Limits::default(), OffsetDateTime::UNIX_EPOCH)
        .await
        .unwrap();
    assert_eq!(graph.nodes.len(), 300, "{label}");
    assert_eq!(graph.edges.len(), 1_000, "{label}");
    assert!(
        graph
            .edges
            .iter()
            .all(|e| e.occurrences.len() == profile.occurrences),
        "{label}"
    );
    let size = serde_json::to_vec(&graph).unwrap().len();
    println!("{label}: {size} bytes");
    size
}

const ORDINARY: Profile = Profile {
    job_id: "build-and-test",
    job_id_repeat: 1,
    occurrences: 1,
    action_name: "Set up the tool",
    action_name_repeat: 1,
};

#[tokio::test]
async fn ordinary_graphs_at_the_bounds_fit_in_a_snapshot() {
    let one = measure("ordinary, 1 occurrence", ORDINARY).await;
    assert!(one < MAX_SNAPSHOT_BYTES / 2);
    let twenty = Profile {
        occurrences: 20,
        ..ORDINARY
    };
    let twenty = measure("ordinary, 20 occurrences", twenty).await;
    assert!(twenty < MAX_SNAPSHOT_BYTES);
}

#[tokio::test]
async fn contrived_graphs_at_the_bounds_do_not_fit() {
    // Assez long, mais les emplacements restent distincts sous les 200 caractères gardés.
    let ascii = Profile {
        job_id: "j",
        job_id_repeat: 183,
        occurrences: 20,
        ..ORDINARY
    };
    let size = measure("long ASCII job ids, 20 occurrences", ascii).await;
    assert!(size > MAX_SNAPSHOT_BYTES);
    // Caractères de contrôle : 6 octets chacun une fois écrits en JSON.
    let escaped = Profile {
        job_id: "\\x01",
        action_name: "\\x01",
        action_name_repeat: 200,
        ..ascii
    };
    let size = measure("escaped control characters, 20 occurrences", escaped).await;
    assert!(size > 10 * MAX_SNAPSHOT_BYTES);
    assert!(size < 13 * MAX_SNAPSHOT_BYTES);
}
