/** Made-up documents for the tests and measurements, ordered as the contract orders them. */
import type { Graph, GraphEdge, GraphNode } from "./model.ts";

function node(id: string, name: string, extra: Partial<GraphNode> = {}): GraphNode {
	return { id, name, kind: "action", entrypoint: false, status: "analyzed", ...extra };
}

function edge(from: string, to: string, kind = "uses"): GraphEdge {
	return { id: `e:${from}>${to}:${kind}`, from, to, kind };
}

/** Sorted by position of `from` then `to` in `nodes`, as the contract guarantees. */
function sortEdges(nodes: readonly GraphNode[], edges: GraphEdge[]): GraphEdge[] {
	const index = new Map(nodes.map((n, position) => [n.id, position]));
	const at = (id: string) => index.get(id) ?? 0;
	return edges.toSorted((a, b) => at(a.from) - at(b.from) || at(a.to) - at(b.to));
}

/**
 * Ids carry `/`, `@` and `:`, and several differ only by these separators. Holds a cycle
 * (build, setup) and a node calling itself (loop).
 */
export function smallGraph(): Graph {
	const ci = "n:org/repo/.github/workflows/ci.yml";
	const release = "n:org/repo/.github/workflows/release.yml";
	const checkout = "n:actions/checkout@v7";
	const build = "n:org/shared/build@v1";
	const lint = "n:org@shared/build:v1";
	const loop = "n:org/shared/loop@main";
	const setup = "n:org/shared:build@v1";
	const image = "n:docker://alpine:3";
	const nodes = [
		node(ci, "ci.yml", { kind: "workflow", entrypoint: true }),
		node(release, "release.yml", { kind: "workflow", entrypoint: true }),
		node(checkout, "actions/checkout", { version: { requested: "v7" } }),
		node(build, "build", { kind: "workflow" }),
		node(lint, "lint", { status: "failed", reason: "repository_not_found" }),
		node(loop, "loop"),
		node(setup, "setup"),
		node(image, "alpine:3", {
			kind: "container-image",
			status: "not_analyzed",
			reason: "not_followed",
		}),
	];
	const edges = [
		edge(ci, checkout),
		edge(ci, build, "calls"),
		edge(ci, lint),
		edge(release, build, "calls"),
		edge(release, loop),
		edge(build, setup),
		edge(loop, loop),
		edge(setup, build, "calls"),
		edge(setup, image),
	];
	return { nodes, edges: sortEdges(nodes, edges) };
}

/** Deterministic pseudo-random generator (mulberry32). */
function random(seed: number) {
	let state = seed;
	return (below: number) => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below);
	};
}

const denseId = (i: number) => `n:org/repo-${i % 17}/action-${i}@v${i % 5}`;

/** Breadth-first from the entry points, targets in their current order: the contract order. */
function inContractOrder(nodes: GraphNode[], edges: GraphEdge[]): Graph {
	const byId = new Map(nodes.map((n, position) => [n.id, { node: n, position }]));
	const queue = nodes.filter((n) => n.entrypoint).map((n) => n.id);
	const seen = new Set(queue);
	for (const from of queue) {
		const targets = edges
			.filter((e) => e.from === from && !seen.has(e.to))
			.map((e) => e.to)
			.toSorted((a, b) => byId.get(a)!.position - byId.get(b)!.position);
		for (const to of targets) {
			seen.add(to);
			queue.push(to);
		}
	}
	const ordered = queue.map((id) => byId.get(id)!.node);
	return { nodes: ordered, edges: sortEdges(ordered, edges) };
}

/**
 * The bounds of ADR 0005 (300 nodes, 1 000 edges) with the shape expected from GitHub workflows:
 * four levels, edges going down to a lower level, and only `cycles` edges going back up.
 */
export function layeredGraph(cycles = 5, edgeCount = 1000): Graph {
	const pick = random(9);
	// Workflows, reusable workflows, composite actions, plain actions.
	const sizes = [40, 20, 60, 180];
	const starts = [0, 40, 60, 120];
	const nodes = sizes.flatMap((size, level) =>
		Array.from({ length: size }, (_, i) =>
			node(`n:org/level-${level}/item-${i}@v1`, `level-${level}/item-${i}`, {
				kind: level < 2 ? "workflow" : "action",
				entrypoint: level === 0,
				...(level === 3 && i % 23 === 22
					? { status: "failed", reason: "repository_not_found" }
					: {}),
			}),
		),
	);
	const edges = new Map<string, GraphEdge>();
	const link = (from: number, to: number) => {
		const added = edge(nodes[from]!.id, nodes[to]!.id);
		edges.set(added.id, added);
	};
	const inLevel = (level: number) => starts[level]! + pick(sizes[level]!);
	for (let level = 1; level < sizes.length; level++) {
		for (let i = 0; i < sizes[level]!; i++) link(inLevel(level - 1), starts[level]! + i);
	}
	while (edges.size < edgeCount - cycles) {
		const level = pick(3);
		// Mostly one level down, sometimes two (a workflow using an action directly).
		link(inLevel(level), inLevel(Math.min(3, level + (pick(5) === 0 ? 2 : 1))));
	}
	while (edges.size < edgeCount) link(inLevel(2), inLevel(1));
	return inContractOrder(nodes, [...edges.values()]);
}

/**
 * Worst case at the same bounds: random links, hence many cycles and very long layered paths,
 * within the depth bound of ADR 0005 and the node order of the contract.
 */
export function denseGraph(nodeCount = 300, edgeCount = 1000, entryCount = 12): Graph {
	const pick = random(9);
	const nodes: GraphNode[] = [];
	const parentOf: number[] = [];
	const edges = new Map<string, GraphEdge>();
	const link = (from: number, to: number) => {
		const added = edge(denseId(from), denseId(to));
		edges.set(added.id, added);
	};
	let parent = 0;
	for (let i = 0; i < nodeCount; i++) {
		const entrypoint = i < entryCount;
		nodes.push(
			node(denseId(i), entrypoint ? `workflow-${i}.yml` : `org/action-${i}`, {
				kind: entrypoint ? "workflow" : "action",
				entrypoint,
				...(i % 23 === 22 ? { status: "failed", reason: "repository_not_found" } : {}),
			}),
		);
		if (entrypoint) continue;
		// Parents never go backwards: the node order stays a breadth-first walk.
		if (pick(3) === 0 && parent < i - 1) parent++;
		parentOf[i] = parent;
		link(parent, i);
	}
	while (edges.size < edgeCount) {
		const from = pick(nodeCount);
		const to = pick(nodeCount);
		// Only towards nodes already discovered when `from` is visited, which keeps the order.
		if ((parentOf[to] ?? -1) <= from) link(from, to);
	}
	return { nodes, edges: sortEdges(nodes, [...edges.values()]) };
}
