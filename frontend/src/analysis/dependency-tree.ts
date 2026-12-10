/**
 * The nested list built from `nodes` and `edges`, both in the order the API guarantees (ADR 0003):
 * the neighbors of a node are only put back in the order of `nodes`.
 */
import type { Analysis, AnalysisEdge, AnalysisNode } from "./contract.ts";

export type Row = {
	/** Unique in the list: a node appears once per path that leads to it. */
	key: string;
	node: AnalysisNode;
	children: Row[];
	/** The node is one of its own ancestors: not expanded again. */
	cycle: boolean;
	/** Its dependencies are listed above and are not repeated. */
	repeated: boolean;
};

export type DependencyTree = {
	/** One per entry point. */
	workflows: Row[];
	/** Dependencies no displayed link leads to, which happens when links are omitted. */
	unlinked: Row[];
};

/**
 * Shared dependencies are written under each of their callers, and the number of paths of a graph
 * grows exponentially: past this many rows, a node already expanded is not expanded again.
 */
export const REPEAT_LIMIT = 2000;

export type Link = { node: AnalysisNode; assumed: boolean };

function append(map: Map<string, AnalysisEdge[]>, key: string, edge: AnalysisEdge) {
	const list = map.get(key);
	if (list) list.push(edge);
	else map.set(key, [edge]);
}

/** Lookups over one analysis, in the order of `nodes`. */
export function indexAnalysis({ nodes, edges }: Pick<Analysis, "nodes" | "edges">) {
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const position = new Map(nodes.map((node, index) => [node.id, index]));
	const outgoing = new Map<string, AnalysisEdge[]>();
	const incoming = new Map<string, AnalysisEdge[]>();
	for (const edge of edges) {
		if (!byId.has(edge.from) || !byId.has(edge.to)) continue;
		append(outgoing, edge.from, edge);
		append(incoming, edge.to, edge);
	}

	/** One entry per node, even with links of two kinds; assumed only if all of them are. */
	const links = (list: AnalysisEdge[] | undefined, end: "from" | "to"): Link[] => {
		const assumed = new Map<string, boolean>();
		for (const edge of list ?? []) {
			assumed.set(edge[end], (assumed.get(edge[end]) ?? true) && edge.assumed);
		}
		return [...assumed]
			.toSorted(([a], [b]) => position.get(a)! - position.get(b)!)
			.map(([id, flag]) => ({ node: byId.get(id)!, assumed: flag }));
	};

	const callees = (id: string) => links(outgoing.get(id), "to");

	return {
		callers: (id: string) => links(incoming.get(id), "from"),
		callees,
		/** Whether the node can be reached again from what it calls. */
		inCycle(id: string) {
			const seen = new Set<string>();
			const queue = [id];
			for (const current of queue) {
				for (const edge of outgoing.get(current) ?? []) {
					if (edge.to === id) return true;
					if (seen.has(edge.to)) continue;
					seen.add(edge.to);
					queue.push(edge.to);
				}
			}
			return false;
		},
	};
}

export type AnalysisIndex = ReturnType<typeof indexAnalysis>;

/** The first occurrence of each node, in the order the list is read: its row key. */
export function firstRows({ workflows, unlinked }: DependencyTree): Map<string, string> {
	const first = new Map<string, string>();
	const walk = (rows: Row[]) => {
		for (const { key, node, children } of rows) {
			if (!first.has(node.id)) first.set(node.id, key);
			walk(children);
		}
	};
	walk(workflows);
	walk(unlinked);
	return first;
}

export function buildTree(
	nodes: readonly AnalysisNode[],
	index: AnalysisIndex,
	repeatLimit = REPEAT_LIMIT,
): DependencyTree {
	let count = 0;
	const expanded = new Set<string>();
	const ancestors = new Set<string>();

	const row = (node: AnalysisNode, key: string, root: boolean): Row => {
		count += 1;
		const cycle = ancestors.has(node.id);
		const callees = cycle ? [] : index.callees(node.id);
		const repeated = !root && callees.length > 0 && expanded.has(node.id) && count > repeatLimit;
		let children: Row[] = [];
		if (!cycle && !repeated) {
			expanded.add(node.id);
			ancestors.add(node.id);
			children = callees.map((link) => row(link.node, `${key}/${link.node.id}`, false));
			ancestors.delete(node.id);
		}
		return { key, node, children, cycle, repeated };
	};

	const workflows = nodes.filter((node) => node.entrypoint).map((node) => row(node, node.id, true));
	const unlinked: Row[] = [];
	// First what nothing calls, then what is only part of a loop cut off from the entry points.
	for (const orphansOnly of [true, false]) {
		for (const node of nodes) {
			if (node.entrypoint || expanded.has(node.id)) continue;
			if (orphansOnly && index.callers(node.id).length > 0) continue;
			unlinked.push(row(node, node.id, true));
		}
	}
	return { workflows, unlinked };
}
