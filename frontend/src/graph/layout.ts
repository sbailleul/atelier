/**
 * Layered left-to-right layout by `elkjs`, with the settings of ADR 0007. Pure: the graph and the
 * height of each node in, positions out. The engine is given by the caller (a Web Worker in the
 * browser), so that nothing of it is loaded with this module.
 */
import type { ElkNode } from "elkjs/lib/elk-api";

import type { Graph } from "./model.ts";

export const NODE_WIDTH = 176;
/** Smallest node at zoom 1: still 24 px at the minimum zoom (WCAG 2.5.8). */
export const MIN_NODE_HEIGHT = 60;

export const LAYOUT_OPTIONS = {
	"elk.algorithm": "layered",
	"elk.direction": "RIGHT",
	"elk.spacing.nodeNode": "16",
	"elk.layered.spacing.nodeNodeBetweenLayers": "64",
	"elk.edgeRouting": "POLYLINE",
	"elk.layered.thoroughness": "1",
	// Never 0, which asks ELK for a random seed.
	"elk.randomSeed": "1",
};

/** Height of each node; `MIN_NODE_HEIGHT` for the ones left out. */
export type Heights = ReadonlyMap<string, number>;

/** Top-left corner of each node, keyed by node id. */
export type Positions = ReadonlyMap<string, { x: number; y: number }>;

export type LayoutEngine = (graph: ElkNode) => Promise<ElkNode>;

/** Nodes and edges in the order of the contract, which makes the result reproducible. */
export function toElkGraph({ nodes, edges }: Graph, heights: Heights = new Map()): ElkNode {
	const known = new Set(nodes.map((node) => node.id));
	return {
		// Not a node id of the contract.
		id: "layout:root",
		layoutOptions: LAYOUT_OPTIONS,
		children: nodes.map(({ id }) => ({
			id,
			width: NODE_WIDTH,
			height: heights.get(id) ?? MIN_NODE_HEIGHT,
		})),
		edges: edges
			.filter(({ from, to }) => known.has(from) && known.has(to))
			.map(({ id, from, to }) => ({ id, sources: [from], targets: [to] })),
	};
}

export async function layoutGraph(
	graph: Graph,
	heights: Heights,
	engine: LayoutEngine,
): Promise<Positions> {
	const { children = [] } = await engine(toElkGraph(graph, heights));
	return new Map(children.map(({ id, x = 0, y = 0 }) => [id, { x, y }]));
}
