import { expect, test } from "vitest";

import type { AnalysisEdge, AnalysisNode } from "./contract.ts";
import { buildTree, indexAnalysis, type Row } from "./dependency-tree.ts";
import { listedAnalysisOf } from "./fixtures.ts";

/** `a(b,c*)`: `*` marks a cycle, `^` dependencies shown above. */
const written = (rows: Row[]): string =>
	rows
		.map(({ node, children, cycle, repeated }) => {
			const mark = cycle ? "*" : repeated ? "^" : "";
			return `${node.id}${mark}${children.length > 0 ? `(${written(children)})` : ""}`;
		})
		.join(",");

function graph(ids: string[], links: string[], entrypoints = 1) {
	const nodes: AnalysisNode[] = ids.map((id, position) => ({
		id,
		kind: "action",
		name: id,
		entrypoint: position < entrypoints,
		status: "analyzed",
	}));
	const edges: AnalysisEdge[] = links.map((link) => {
		const [from = "", to = ""] = link.split(">");
		return { id: link, from, to, kind: "uses", assumed: false, occurrences: [] };
	});
	return { nodes, edges };
}

function tree(ids: string[], links: string[], entrypoints?: number, limit?: number) {
	const { nodes, edges } = graph(ids, links, entrypoints);
	const built = buildTree(nodes, indexAnalysis({ nodes, edges }), limit);
	return [written(built.workflows), written(built.unlinked)];
}

test("nests the dependencies under each workflow, in the order of `nodes`", () => {
	// The edges are given out of order: the order of `nodes` wins.
	expect(tree(["w", "x", "a", "b", "c"], ["w>b", "w>a", "x>a", "a>c"], 2)).toEqual([
		"w(a(c),b),x(a(c))",
		"",
	]);
});

test("does not expand again a node of the current branch", () => {
	expect(tree(["w", "a", "b"], ["w>a", "a>b", "b>a", "b>w"])).toEqual(["w(a(b(w*,a*)))", ""]);
	expect(tree(["w", "a"], ["w>a", "a>a"])).toEqual(["w(a(a*))", ""]);
});

test("keeps the nodes that no displayed link leads to, once", () => {
	expect(tree(["w", "a", "b", "c", "d"], ["c>b", "d>a", "a>d"])).toEqual(["w", "c(b),a(d(a*))"]);
});

test("stops repeating shared dependencies past the limit, but lists every link once", () => {
	expect(tree(["w", "x", "a", "b"], ["w>a", "x>a", "a>b"], 2, 3)).toEqual(["w(a(b)),x(a^)", ""]);
});

test("stays small when the paths grow exponentially", () => {
	// 149 layers of two nodes, each calling both of the next: about 2^149 paths.
	const ids = ["w", ...Array.from({ length: 298 }, (_, i) => `n${i}`)];
	const links = ["w>n0", "w>n1"];
	for (let layer = 0; layer < 148; layer += 1) {
		for (const from of [0, 1]) {
			for (const to of [0, 1]) links.push(`n${layer * 2 + from}>n${layer * 2 + 2 + to}`);
		}
	}
	const { nodes, edges } = graph(ids, links);
	let rows = 0;
	const seen = new Set<string>();
	const walk = (list: Row[]) => {
		for (const row of list) {
			rows += 1;
			seen.add(row.node.id);
			walk(row.children);
		}
	};
	walk(buildTree(nodes, indexAnalysis({ nodes, edges })).workflows);
	expect(rows).toBeLessThan(2000 + 2 * edges.length);
	expect(seen.size).toBe(ids.length);
});

test("gives the callers, the callees and the cycles of a node", () => {
	const index = indexAnalysis(listedAnalysisOf("o/r"));
	const ids = (id: string) => ({
		callers: index.callers(id).map((link) => `${link.node.id}${link.assumed ? "?" : ""}`),
		callees: index.callees(id).map((link) => link.node.id),
		cycle: index.inCycle(id),
	});
	expect(ids("setup")).toEqual({
		callers: ["ci?", "release?", "cache"],
		callees: ["cache", "image"],
		cycle: true,
	});
	expect(ids("build").cycle).toBe(false);
});
