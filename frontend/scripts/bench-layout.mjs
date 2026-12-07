// Reproducible timing of the layout outside the browser: `pnpm bench:layout`.
import { graphlib, layout } from "@dagrejs/dagre";

import { denseGraph, layeredGraph } from "../src/lab/synthetic-graph.ts";

function run(graph, options) {
	const g = new graphlib.Graph({ multigraph: true });
	g.setGraph({ rankdir: "LR", nodesep: 16, ranksep: 64 });
	for (const node of graph.nodes) g.setNode(node.id, { width: 176, height: 72 });
	for (const edge of graph.edges) g.setEdge(edge.from, edge.to, {}, edge.id);
	const start = performance.now();
	layout(g, options);
	const ms = Math.round(performance.now() - start);
	const { width, height } = g.graph();
	return { ms, size: `${Math.round(width)} x ${Math.round(height)}` };
}

const shapes = {
	"layered, 0 cycle edge": layeredGraph(0),
	"layered, 5 cycle edges": layeredGraph(5),
	"layered, 50 cycle edges": layeredGraph(50),
	"layered, 5 cycle edges, 600 links": layeredGraph(5, 600),
	"layered, 5 cycle edges, 400 links": layeredGraph(5, 400),
	dense: denseGraph(),
};
const options = {
	default: {},
	disableOptimalOrderHeuristic: { disableOptimalOrderHeuristic: true },
};

const rows = [];
for (const [shape, graph] of Object.entries(shapes)) {
	for (const [name, value] of Object.entries(options)) {
		const { ms, size } = run(graph, value);
		rows.push({ shape, nodes: graph.nodes.length, links: graph.edges.length, name, ms, size });
	}
}
console.table(rows);
