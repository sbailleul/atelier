// Reproducible timing of the layout outside the browser: `pnpm bench:layout`.
// The settings are those of the application, imported, not copied.
import ELK from "elkjs/lib/elk.bundled.js";

import { layoutGraph, MIN_NODE_HEIGHT, NODE_WIDTH } from "../src/graph/layout.ts";
import { denseGraph, layeredGraph } from "../src/graph/synthetic-graph.ts";

const shapes = {
	"layered, 0 cycle edge": layeredGraph(0),
	"layered, 5 cycle edges": layeredGraph(5),
	"layered, 50 cycle edges": layeredGraph(50),
	"layered, 5 cycle edges, 600 links": layeredGraph(5, 600),
	"layered, 5 cycle edges, 400 links": layeredGraph(5, 400),
	dense: denseGraph(),
};

const elk = new ELK();
const rows = [];
for (const [shape, graph] of Object.entries(shapes)) {
	const start = performance.now();
	const positions = await layoutGraph(graph, new Map(), (input) => elk.layout(input));
	const ms = Math.round(performance.now() - start);
	const points = [...positions.values()];
	const width = Math.round(Math.max(...points.map((p) => p.x)) + NODE_WIDTH);
	const height = Math.round(Math.max(...points.map((p) => p.y)) + MIN_NODE_HEIGHT);
	rows.push({
		shape,
		nodes: graph.nodes.length,
		links: graph.edges.length,
		ms,
		size: `${width} x ${height}`,
	});
}
console.table(rows);
