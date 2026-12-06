//! Interprétation d'une valeur `uses:` (ADR 0003, « Résolution des références GitHub »).

use super::name::{RepoName, truncate_chars, valid_path, valid_ref};
use crate::graph::{EdgeKind, NodeKind, Reference, Spec};

/// Où est écrit le `uses:`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Level {
    /// `jobs.<id>.uses` : un workflow réutilisable.
    Job,
    /// `steps[*].uses` : une action ou une image.
    Step,
}

/// Le fichier qui déclare.
pub struct Origin<'a> {
    pub namespace: &'a str,
    /// `@ref` du fichier, absent pour le dépôt analysé.
    pub requested: Option<&'a str>,
    /// Commit lu.
    pub commit: &'a str,
    pub root: &'a RepoName,
    pub root_commit: &'a str,
}

/// Longueur maximale d'un texte déclaré gardé comme nom ou identité.
const MAX_DECLARED: usize = 200;

pub const PROVIDER_URL: &str = "https://github.com";

fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

pub(crate) fn blob_url(namespace: &str, git_ref: &str, path: &str) -> String {
    format!("{PROVIDER_URL}/{namespace}/blob/{git_ref}/{path}")
}

fn tree_url(namespace: &str, git_ref: &str, path: &str) -> String {
    if path.is_empty() {
        format!("{PROVIDER_URL}/{namespace}/tree/{git_ref}")
    } else {
        format!("{PROVIDER_URL}/{namespace}/tree/{git_ref}/{path}")
    }
}

struct Target<'a> {
    namespace: &'a str,
    path: &'a str,
    requested: Option<&'a str>,
    revision: Option<&'a str>,
    /// `@ref` ou commit utilisé pour l'adresse à ouvrir.
    url_ref: &'a str,
    repo_name: &'a str,
    assumed: bool,
}

fn resource(level: Level, t: &Target<'_>) -> Reference {
    let (kind, edge, name, url) = match level {
        Level::Job => (
            NodeKind::Workflow,
            EdgeKind::Calls,
            file_name(t.path).to_owned(),
            blob_url(t.namespace, t.url_ref, t.path),
        ),
        Level::Step => (
            NodeKind::Action,
            EdgeKind::Uses,
            if t.path.is_empty() {
                t.repo_name.to_owned()
            } else {
                file_name(t.path).to_owned()
            },
            tree_url(t.namespace, t.url_ref, t.path),
        ),
    };
    Reference {
        spec: Spec {
            kind,
            name,
            namespace: Some(t.namespace.to_owned()),
            path: Some(t.path.to_owned()),
            requested: t.requested.map(str::to_owned),
            declared: None,
            url: Some(url),
            revision: t.revision.map(str::to_owned),
        },
        edge,
        location: String::new(),
        assumed: t.assumed,
    }
}

fn unknown(text: &str, level: Level) -> Reference {
    let declared = truncate_chars(text, MAX_DECLARED);
    Reference {
        spec: Spec {
            kind: NodeKind::Unknown,
            name: declared.clone(),
            namespace: None,
            path: None,
            requested: None,
            declared: Some(declared),
            url: None,
            revision: None,
        },
        edge: edge_of(level),
        location: String::new(),
        assumed: false,
    }
}

fn edge_of(level: Level) -> EdgeKind {
    match level {
        Level::Job => EdgeKind::Calls,
        Level::Step => EdgeKind::Uses,
    }
}

fn image(text: &str) -> Reference {
    let declared = truncate_chars(text, MAX_DECLARED);
    Reference {
        spec: Spec {
            kind: NodeKind::ContainerImage,
            name: declared.clone(),
            namespace: None,
            path: None,
            requested: None,
            declared: Some(declared),
            url: None,
            revision: None,
        },
        edge: EdgeKind::Uses,
        location: String::new(),
        assumed: false,
    }
}

/// Résout un `uses:` ; `location` est à renseigner par l'appelant. Une référence illisible
/// donne un nœud `unknown`, jamais une erreur.
#[must_use]
pub fn resolve(uses: &str, level: Level, origin: &Origin<'_>) -> Reference {
    let text = uses.trim();
    if text.contains("${{") {
        return unknown(text, level);
    }
    if let Some(image_ref) = text.strip_prefix("docker://") {
        // Une image n'est valable qu'au niveau d'une étape.
        return if level == Level::Step && !image_ref.is_empty() {
            image(text)
        } else {
            unknown(text, level)
        };
    }

    // Même dépôt, même commit que le fichier qui déclare, version héritée pour l'identité.
    let inherit = |path: &str| {
        let t = Target {
            namespace: origin.namespace,
            path,
            requested: origin.requested,
            revision: Some(origin.commit),
            url_ref: origin.requested.unwrap_or(origin.commit),
            repo_name: origin
                .namespace
                .rsplit('/')
                .next()
                .unwrap_or(origin.namespace),
            assumed: false,
        };
        resource(level, &t)
    };
    let path_ok = |path: &str| (path.is_empty() && level == Level::Step) || valid_path(path);

    if let Some(path) = text.strip_prefix("$/") {
        let path = path.strip_suffix('/').unwrap_or(path);
        return if path_ok(path) {
            inherit(path)
        } else {
            unknown(text, level)
        };
    }
    if let Some(path) = text.strip_prefix("./") {
        let path = path.strip_suffix('/').unwrap_or(path);
        if !path_ok(path) {
            return unknown(text, level);
        }
        return match level {
            Level::Job => inherit(path),
            // Dans une étape, `./` vise l'espace de travail du job : on suppose le dépôt analysé.
            Level::Step => {
                let namespace = origin.root.full();
                let t = Target {
                    namespace: &namespace,
                    path,
                    requested: None,
                    revision: Some(origin.root_commit),
                    url_ref: origin.root_commit,
                    repo_name: origin.root.repo(),
                    assumed: true,
                };
                resource(level, &t)
            }
        };
    }

    let Some((target, git_ref)) = text.split_once('@') else {
        return unknown(text, level);
    };
    let mut parts = target.splitn(3, '/');
    let (Some(owner), Some(repo)) = (parts.next(), parts.next()) else {
        return unknown(text, level);
    };
    let path = parts.next().unwrap_or("");
    let path = path.strip_suffix('/').unwrap_or(path);
    let Some(repo_name) = RepoName::new(owner, repo) else {
        return unknown(text, level);
    };
    if !valid_ref(git_ref) || !path_ok(path) {
        return unknown(text, level);
    }
    let namespace = repo_name.full();
    let t = Target {
        namespace: &namespace,
        path,
        requested: Some(git_ref),
        revision: None,
        url_ref: git_ref,
        repo_name: repo_name.repo(),
        assumed: false,
    };
    resource(level, &t)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn root() -> RepoName {
        RepoName::new("me", "app").unwrap()
    }

    fn origin<'a>(
        root: &'a RepoName,
        namespace: &'a str,
        requested: Option<&'a str>,
    ) -> Origin<'a> {
        Origin {
            namespace,
            requested,
            commit: "c0mm1t",
            root,
            root_commit: "r00t",
        }
    }

    #[test]
    fn remote_action_keeps_ref() {
        let r = root();
        let got = resolve(
            "actions/checkout@v4",
            Level::Step,
            &origin(&r, "me/app", None),
        );
        assert_eq!(got.spec.kind, NodeKind::Action);
        assert_eq!(got.spec.namespace.as_deref(), Some("actions/checkout"));
        assert_eq!(got.spec.path.as_deref(), Some(""));
        assert_eq!(got.spec.requested.as_deref(), Some("v4"));
        assert_eq!(got.spec.revision, None);
        assert_eq!(got.edge, EdgeKind::Uses);
        assert!(!got.assumed);
        assert_eq!(got.spec.name, "checkout");
        assert_eq!(
            got.spec.url.as_deref(),
            Some("https://github.com/actions/checkout/tree/v4")
        );
    }

    #[test]
    fn remote_action_subpath_and_remote_workflow() {
        let r = root();
        let a = resolve("o/r/sub/dir@main", Level::Step, &origin(&r, "me/app", None));
        assert_eq!(a.spec.path.as_deref(), Some("sub/dir"));
        assert_eq!(a.spec.name, "dir");
        let w = resolve(
            "o/shared/.github/workflows/build.yml@feature/x",
            Level::Job,
            &origin(&r, "me/app", None),
        );
        assert_eq!(w.spec.kind, NodeKind::Workflow);
        assert_eq!(w.edge, EdgeKind::Calls);
        assert_eq!(w.spec.requested.as_deref(), Some("feature/x"));
        assert_eq!(
            w.spec.url.as_deref(),
            Some("https://github.com/o/shared/blob/feature/x/.github/workflows/build.yml")
        );
    }

    #[test]
    fn local_job_reference_inherits_version_and_commit() {
        let r = root();
        let got = resolve(
            "./.github/workflows/b.yml",
            Level::Job,
            &origin(&r, "o/shared", Some("v4")),
        );
        assert_eq!(got.spec.namespace.as_deref(), Some("o/shared"));
        assert_eq!(got.spec.requested.as_deref(), Some("v4"));
        assert_eq!(got.spec.revision.as_deref(), Some("c0mm1t"));
        assert!(!got.assumed);
    }

    #[test]
    fn local_job_in_analyzed_repo_has_no_version() {
        let r = root();
        let got = resolve(
            "./.github/workflows/b.yml",
            Level::Job,
            &origin(&r, "me/app", None),
        );
        assert_eq!(got.spec.requested, None);
        assert_eq!(got.spec.revision.as_deref(), Some("c0mm1t"));
    }

    #[test]
    fn local_step_targets_analyzed_repo_and_is_assumed() {
        let r = root();
        let got = resolve(
            "./.github/actions/x",
            Level::Step,
            &origin(&r, "o/shared", Some("v4")),
        );
        assert_eq!(got.spec.namespace.as_deref(), Some("me/app"));
        assert_eq!(got.spec.requested, None);
        assert_eq!(got.spec.revision.as_deref(), Some("r00t"));
        assert!(got.assumed);
        let root_action = resolve("./", Level::Step, &origin(&r, "me/app", None));
        assert_eq!(root_action.spec.path.as_deref(), Some(""));
        assert_eq!(root_action.spec.name, "app");
    }

    #[test]
    fn dollar_slash_inherits_for_both_levels() {
        let r = root();
        let w = resolve(
            "$/.github/workflows/b.yml",
            Level::Job,
            &origin(&r, "o/s", Some("v1")),
        );
        assert_eq!(w.spec.namespace.as_deref(), Some("o/s"));
        assert_eq!(w.spec.requested.as_deref(), Some("v1"));
        let a = resolve("$/actions/x", Level::Step, &origin(&r, "o/s", Some("v1")));
        assert_eq!(a.spec.kind, NodeKind::Action);
        assert!(!a.assumed);
        let with_ref = resolve(
            "$/actions/x@v2",
            Level::Step,
            &origin(&r, "o/s", Some("v1")),
        );
        assert_eq!(with_ref.spec.kind, NodeKind::Unknown);
    }

    #[test]
    fn docker_image_is_a_container_image_only_in_steps() {
        let r = root();
        let img = resolve(
            "docker://alpine:3.20",
            Level::Step,
            &origin(&r, "me/app", None),
        );
        assert_eq!(img.spec.kind, NodeKind::ContainerImage);
        assert_eq!(img.spec.name, "docker://alpine:3.20");
        let job = resolve(
            "docker://alpine:3.20",
            Level::Job,
            &origin(&r, "me/app", None),
        );
        assert_eq!(job.spec.kind, NodeKind::Unknown);
    }

    #[test]
    fn unreadable_references_become_unknown_nodes() {
        let r = root();
        for text in [
            "${{ matrix.action }}",
            "actions/checkout",
            "checkout@v4",
            "../x@v1",
            "o/r/../x@v1",
            "o/r@v1?x=1",
            "o_o/r@v1",
            "./../x",
            "",
            "docker://",
        ] {
            let got = resolve(text, Level::Step, &origin(&r, "me/app", None));
            assert_eq!(got.spec.kind, NodeKind::Unknown, "{text}");
            assert_eq!(got.spec.name, text.trim(), "{text}");
        }
        let job = resolve(
            "actions/checkout@v4",
            Level::Job,
            &origin(&r, "me/app", None),
        );
        // Un workflow réutilisable demande un chemin.
        assert_eq!(job.spec.kind, NodeKind::Unknown);
        assert_eq!(job.edge, EdgeKind::Calls);
    }

    #[test]
    fn declared_text_is_truncated() {
        let r = root();
        let got = resolve(
            &format!("{}@v1", "x".repeat(500)),
            Level::Step,
            &origin(&r, "me/app", None),
        );
        assert_eq!(got.spec.kind, NodeKind::Unknown);
        assert_eq!(got.spec.name.chars().count(), 201);
    }
}
