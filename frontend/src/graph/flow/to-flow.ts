/** The only conversion from our graph to the types of the rendering library. */
import { type Edge, MarkerType, type Node } from "@xyflow/react";

import type { Analysis, AnalysisEdge, AnalysisNode } from "../../analysis/contract.ts";
import { type Heights, MIN_NODE_HEIGHT, NODE_WIDTH, type Positions } from "../layout.ts";
import type { NodeText } from "../node-text.ts";

export type DependencyFlowNode = Node<{ node: AnalysisNode; text: NodeText }, "dependency">;

export function toFlowNodes(
	{ nodes }: Analysis,
	positions: Positions,
	heights: Heights,
	texts: ReadonlyMap<string, NodeText>,
): DependencyFlowNode[] {
	// In the order of `nodes`: it is the order of the DOM.
	return nodes.map((node) => ({
		id: node.id,
		type: "dependency",
		position: positions.get(node.id) ?? { x: 0, y: 0 },
		width: NODE_WIDTH,
		height: heights.get(node.id) ?? MIN_NODE_HEIGHT,
		data: { node, text: texts.get(node.id)! },
		// The library puts `aria-roledescription` on a wrapper without role, which is invalid.
		domAttributes: { "aria-roledescription": undefined },
	}));
}

/** Solid for `calls` and unknown kinds, dashed for `uses`, finely dotted when assumed. */
function dashes({ kind, assumed }: AnalysisEdge) {
	if (assumed) return "2 3";
	return kind === "uses" ? "7 5" : undefined;
}

/** Grayed by `styles.css` while some links stand out, arrowheads included. */
const EDGE_COLOR = "var(--edge-color, var(--color-input))";

export function toFlowEdges({ edges }: Analysis): Edge[] {
	return edges.map((edge) => ({
		id: edge.id,
		type: "dependency",
		source: edge.from,
		target: edge.to,
		markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_COLOR },
		style: { stroke: EDGE_COLOR, strokeDasharray: dashes(edge) },
		// Decorative: the relation is given in text by the detail and the list.
		domAttributes: { "aria-hidden": true },
	}));
}
