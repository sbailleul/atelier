import { graphlib, layout } from "@dagrejs/dagre";

import type { Graph } from "./model.ts";

export const NODE_WIDTH = 176;
export const NODE_HEIGHT = 72;

/** Top-left corner of each node, keyed by node id. */
export type Positions = ReadonlyMap<string, { x: number; y: number }>;

/**
 * Layered left-to-right layout. Nodes and edges are inserted in the order of the contract,
 * which makes the result reproducible for a given document.
 */
export function layoutGraph({ nodes, edges }: Graph): Positions {
	const dagreGraph = new graphlib.Graph({ multigraph: true });
	dagreGraph.setGraph({ rankdir: "LR", nodesep: 16, ranksep: 64 });
	for (const node of nodes) {
		dagreGraph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
	}
	for (const edge of edges) {
		dagreGraph.setEdge(edge.from, edge.to, {}, edge.id);
	}
	layout(dagreGraph);
	return new Map(
		nodes.map((node) => {
			const { x, y } = dagreGraph.node(node.id) as { x: number; y: number };
			return [node.id, { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 }];
		}),
	);
}
