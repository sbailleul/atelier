//! Parcours en largeur et assemblage du document (ADR 0003, 0005).

use std::collections::{BTreeSet, HashMap, HashSet};
use std::time::Instant;

use time::OffsetDateTime;

use super::id::edge_id;
use super::model::{
    Edge, EdgeKind, FailureReason, Graph, Issue, IssueCode, Node, NodeKind, Occurrence, Omitted,
    SkipReason, SourceInfo, Status, Summary, TruncationCause, Version,
};
use super::{AnalysisError, Limits, Read, Reference, Source, Spec, Stop};

/// Plafond des identités omises retenues, pour borner la mémoire (ADR 0003).
const OMITTED_CAP: usize = 1_000;
/// Occurrences gardées par lien, tronquées sans signalement (ADR 0005).
const OCCURRENCE_CAP: usize = 20;
/// Problèmes dans la réponse ; le dernier est `issue_limit` au-delà (ADR 0005).
const ISSUE_CAP: usize = 100;

struct Slot {
    id: String,
    spec: Spec,
    depth: usize,
    entrypoint: bool,
    status: Option<Status>,
    resolved: Option<String>,
    name: Option<String>,
}

struct EdgeAcc {
    from: usize,
    to: usize,
    kind: EdgeKind,
    assumed: bool,
    occurrences: Vec<Occurrence>,
}

struct Builder<'a> {
    provider: &'static str,
    limits: &'a Limits,
    slots: Vec<Slot>,
    index: HashMap<String, usize>,
    edges: Vec<EdgeAcc>,
    edge_index: HashMap<(usize, usize, EdgeKind), usize>,
    omitted_dependencies: HashSet<String>,
    omitted_edges: HashSet<String>,
    omitted_entrypoints: u32,
    causes: BTreeSet<TruncationCause>,
    quota_reset_at: Option<OffsetDateTime>,
}

fn insert_capped(set: &mut HashSet<String>, id: String) {
    if set.len() < OMITTED_CAP {
        set.insert(id);
    }
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

impl<'a> Builder<'a> {
    fn new(provider: &'static str, limits: &'a Limits) -> Self {
        Self {
            provider,
            limits,
            slots: Vec::new(),
            index: HashMap::new(),
            edges: Vec::new(),
            edge_index: HashMap::new(),
            omitted_dependencies: HashSet::new(),
            omitted_edges: HashSet::new(),
            omitted_entrypoints: 0,
            causes: BTreeSet::new(),
            quota_reset_at: None,
        }
    }

    fn push(&mut self, id: String, spec: Spec, depth: usize, entrypoint: bool) -> usize {
        let status = match spec.kind {
            NodeKind::Unknown => Some(Status::Failed(FailureReason::InvalidReference)),
            NodeKind::ContainerImage => Some(Status::NotAnalyzed(SkipReason::NotFollowed)),
            NodeKind::Workflow | NodeKind::Action => None,
        };
        let position = self.slots.len();
        self.index.insert(id.clone(), position);
        self.slots.push(Slot {
            id,
            spec,
            depth,
            entrypoint,
            status,
            resolved: None,
            name: None,
        });
        position
    }

    fn add_entrypoints(&mut self, mut specs: Vec<Spec>) {
        specs.sort_by(|a, b| a.path.cmp(&b.path));
        let mut seen = 0usize;
        for spec in specs {
            let id = spec.id(self.provider);
            if self.index.contains_key(&id) {
                continue;
            }
            seen += 1;
            if seen > self.limits.max_entrypoints {
                self.omitted_entrypoints = self.omitted_entrypoints.saturating_add(1);
                self.causes.insert(TruncationCause::EntrypointLimit);
            } else if self.slots.len() >= self.limits.max_nodes {
                self.omitted_entrypoints = self.omitted_entrypoints.saturating_add(1);
                self.causes.insert(TruncationCause::NodeLimit);
            } else {
                self.push(id, spec, 0, true);
            }
        }
    }

    /// Position du nœud de cette identité, créé si la borne le permet ; sinon l'`id` omis.
    fn ensure_node(&mut self, spec: Spec, depth: usize) -> Result<usize, String> {
        let id = spec.id(self.provider);
        if let Some(&position) = self.index.get(&id) {
            return Ok(position);
        }
        if self.slots.len() >= self.limits.max_nodes {
            self.causes.insert(TruncationCause::NodeLimit);
            insert_capped(&mut self.omitted_dependencies, id.clone());
            return Err(id);
        }
        Ok(self.push(id, spec, depth, false))
    }

    fn add_references(&mut self, from: usize, mut references: Vec<Reference>) {
        // Tri stable : les cibles sont visitées par namespace, path puis version demandée ;
        // les occurrences d'une même cible gardent l'ordre du fichier.
        references.sort_by(|a, b| a.spec.sort_key().cmp(&b.spec.sort_key()));
        let depth = self.slots[from].depth + 1;
        for reference in references {
            let Reference {
                spec,
                edge,
                location,
                assumed,
            } = reference;
            match self.ensure_node(spec, depth) {
                Ok(to) => self.add_edge(from, to, edge, location, assumed),
                Err(to_id) => {
                    let id = edge_id(&self.slots[from].id, &to_id, edge.as_str());
                    insert_capped(&mut self.omitted_edges, id);
                }
            }
        }
    }

    fn add_edge(
        &mut self,
        from: usize,
        to: usize,
        kind: EdgeKind,
        location: String,
        assumed: bool,
    ) {
        if let Some(&position) = self.edge_index.get(&(from, to, kind)) {
            let acc = &mut self.edges[position];
            acc.assumed &= assumed;
            if acc.occurrences.len() < OCCURRENCE_CAP
                && !acc.occurrences.iter().any(|o| o.location == location)
            {
                acc.occurrences.push(Occurrence { location });
            }
            return;
        }
        if self.edges.len() >= self.limits.max_edges {
            self.causes.insert(TruncationCause::EdgeLimit);
            let id = edge_id(&self.slots[from].id, &self.slots[to].id, kind.as_str());
            insert_capped(&mut self.omitted_edges, id);
            return;
        }
        self.edge_index.insert((from, to, kind), self.edges.len());
        self.edges.push(EdgeAcc {
            from,
            to,
            kind,
            assumed,
            occurrences: vec![Occurrence { location }],
        });
    }

    fn mark_stopped(&mut self, position: usize, stop: Stop) {
        let (reason, cause) = match stop {
            Stop::RequestLimit => (SkipReason::RequestLimit, TruncationCause::RequestLimit),
            Stop::Timeout => (SkipReason::Timeout, TruncationCause::Timeout),
            Stop::QuotaExhausted { reset_at } => {
                self.quota_reset_at = Some(reset_at);
                (SkipReason::QuotaExhausted, TruncationCause::QuotaExhausted)
            }
        };
        self.causes.insert(cause);
        self.slots[position].status = Some(Status::NotAnalyzed(reason));
    }

    fn finish(self, source: SourceInfo, now: OffsetDateTime) -> Graph {
        let Self {
            slots,
            mut edges,
            omitted_dependencies,
            omitted_edges,
            omitted_entrypoints,
            causes,
            quota_reset_at,
            ..
        } = self;

        edges.sort_by_key(|e| (e.from, e.to, e.kind));
        let edges: Vec<Edge> = edges
            .into_iter()
            .map(|e| Edge {
                id: edge_id(&slots[e.from].id, &slots[e.to].id, e.kind.as_str()),
                from: slots[e.from].id.clone(),
                to: slots[e.to].id.clone(),
                kind: e.kind,
                assumed: e.assumed,
                occurrences: e.occurrences,
            })
            .collect();

        let omitted = Omitted {
            entrypoints: omitted_entrypoints,
            dependencies: count(omitted_dependencies.len()),
            edges: count(omitted_edges.len()),
        };

        let mut workflows = 0usize;
        let mut dependencies = 0usize;
        let mut missing = 0usize;
        for slot in &slots {
            if slot.entrypoint {
                workflows += 1;
            } else {
                dependencies += 1;
            }
            match slot.status {
                Some(Status::Failed(_)) => missing += 1,
                Some(Status::NotAnalyzed(reason)) if reason != SkipReason::NotFollowed => {
                    missing += 1;
                }
                _ => {}
            }
        }
        let missing = count(missing)
            .saturating_add(omitted.entrypoints)
            .saturating_add(omitted.dependencies);

        let issues = build_issues(&slots, &causes, self.limits);

        let nodes = slots
            .into_iter()
            .map(|slot| {
                let version =
                    (slot.spec.requested.is_some() || slot.resolved.is_some()).then(|| Version {
                        requested: slot.spec.requested.clone(),
                        resolved: slot.resolved.clone(),
                    });
                Node {
                    id: slot.id,
                    kind: slot.spec.kind,
                    name: slot.name.unwrap_or(slot.spec.name),
                    namespace: slot.spec.namespace,
                    path: slot.spec.path,
                    url: slot.spec.url,
                    version,
                    entrypoint: slot.entrypoint,
                    // La boucle de parcours donne un statut à chaque nœud avant `finish`.
                    status: slot
                        .status
                        .unwrap_or(Status::Failed(FailureReason::Unreadable)),
                }
            })
            .collect();

        Graph {
            schema_version: 1,
            source,
            generated_at: now,
            truncated: !causes.is_empty(),
            truncation_causes: causes.iter().copied().collect(),
            quota_reset_at: if causes.contains(&TruncationCause::QuotaExhausted) {
                quota_reset_at
            } else {
                None
            },
            summary: Summary {
                workflows: count(workflows),
                dependencies: count(dependencies),
                missing,
                omitted,
            },
            nodes,
            edges,
            issues,
        }
    }
}

fn cause_message(cause: TruncationCause, limits: &Limits) -> String {
    match cause {
        TruncationCause::QuotaExhausted => {
            "Quota du fournisseur atteint : l'analyse est partielle.".to_owned()
        }
        TruncationCause::Timeout => "Délai d'analyse dépassé : l'analyse est partielle.".to_owned(),
        TruncationCause::DepthLimit => {
            format!("Profondeur maximale de {} atteinte.", limits.max_depth)
        }
        TruncationCause::NodeLimit => format!("Limite de {} nœuds atteinte.", limits.max_nodes),
        TruncationCause::EdgeLimit => format!("Limite de {} liens atteinte.", limits.max_edges),
        TruncationCause::EntrypointLimit => format!(
            "Seuls les {} premiers workflows du dépôt sont analysés.",
            limits.max_entrypoints
        ),
        TruncationCause::RequestLimit => "Limite de requêtes au fournisseur atteinte.".to_owned(),
    }
}

fn failure_message(reason: FailureReason, name: &str) -> String {
    let what = match reason {
        FailureReason::InvalidReference => "Référence invalide",
        FailureReason::NotFound => "Introuvable ou privé",
        FailureReason::Unreadable => "Lecture impossible",
        FailureReason::ParseError => "YAML illisible",
        FailureReason::FileTooLarge => "Fichier trop volumineux",
    };
    format!("{what} : {name}")
}

/// Une entrée par borne atteinte, puis une par nœud en échec, dans l'ordre des nœuds.
/// Au-delà de [`ISSUE_CAP`], le dernier problème est `issue_limit`.
fn build_issues(slots: &[Slot], causes: &BTreeSet<TruncationCause>, limits: &Limits) -> Vec<Issue> {
    let mut issues: Vec<Issue> = Vec::new();
    let mut total = 0usize;
    let mut push = |issue: Issue| {
        total += 1;
        if issues.len() < ISSUE_CAP {
            issues.push(issue);
        }
    };
    for &cause in causes {
        push(Issue {
            code: cause.issue_code(),
            message: cause_message(cause, limits),
            node_id: None,
        });
    }
    for slot in slots {
        if let Some(Status::Failed(reason)) = slot.status {
            push(Issue {
                code: reason.into(),
                message: failure_message(reason, &slot.spec.name),
                node_id: Some(slot.id.clone()),
            });
        }
    }
    if total > ISSUE_CAP {
        issues.truncate(ISSUE_CAP - 1);
        issues.push(Issue {
            code: IssueCode::IssueLimit,
            message: format!(
                "Plus de {ISSUE_CAP} problèmes : la liste est tronquée, le résumé reste exact."
            ),
            node_id: None,
        });
    }
    issues
}

fn expired(deadline: Option<Instant>) -> bool {
    deadline.is_some_and(|d| Instant::now() >= d)
}

/// Analyse le dépôt de `source` et assemble le graphe.
///
/// Une borne atteinte ou une référence en échec donne un graphe partiel, pas une erreur.
/// Seuls l'absence de dépôt ou de workflow, et un quota ou un délai atteints avant tout
/// contenu de workflow racine, sont des erreurs (ADR 0004, 0005).
///
/// # Errors
/// Voir [`AnalysisError`].
pub async fn analyze<S: Source>(
    source: &mut S,
    limits: &Limits,
    now: OffsetDateTime,
) -> Result<Graph, AnalysisError> {
    let opened = source.open().await?;
    if opened.entrypoints.is_empty() {
        return Err(AnalysisError::NoWorkflows);
    }
    let mut builder = Builder::new(source.provider(), limits);
    builder.add_entrypoints(opened.entrypoints);

    let mut root_content = false;
    let mut stop: Option<Stop> = None;
    let mut position = 0;
    while position < builder.slots.len() {
        let slot = &builder.slots[position];
        if slot.status.is_some() {
            position += 1;
            continue;
        }
        if slot.depth >= limits.max_depth {
            builder.slots[position].status = Some(Status::NotAnalyzed(SkipReason::DepthLimit));
            builder.causes.insert(TruncationCause::DepthLimit);
            position += 1;
            continue;
        }
        if stop.is_none() && expired(limits.deadline) {
            stop = Some(Stop::Timeout);
            if !root_content {
                return Err(AnalysisError::Timeout);
            }
        }
        if let Some(stop) = stop {
            builder.mark_stopped(position, stop);
            position += 1;
            continue;
        }

        let outcome = source.read(&builder.slots[position].spec).await;
        match outcome {
            Read::Analyzed {
                resolved,
                name,
                references,
            } => {
                let slot = &mut builder.slots[position];
                slot.status = Some(Status::Analyzed);
                slot.resolved = resolved;
                slot.name = name.filter(|n| !n.is_empty());
                root_content |= slot.entrypoint;
                builder.add_references(position, references);
            }
            Read::Failed { reason, resolved } => {
                let slot = &mut builder.slots[position];
                slot.status = Some(Status::Failed(reason));
                slot.resolved = resolved;
                root_content |= slot.entrypoint && reason == FailureReason::ParseError;
            }
            Read::Stopped(reason) => {
                if !root_content {
                    match reason {
                        Stop::QuotaExhausted { reset_at } => {
                            return Err(AnalysisError::QuotaExhausted { reset_at });
                        }
                        Stop::Timeout => return Err(AnalysisError::Timeout),
                        Stop::RequestLimit => {}
                    }
                }
                stop = Some(reason);
                builder.mark_stopped(position, reason);
            }
        }
        position += 1;
    }

    Ok(builder.finish(opened.source, now))
}
