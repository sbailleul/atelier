/** The only conversion from our graph to the types of the rendering library. */
import { type Edge, MarkerType, type Node } from "@xyflow/react";

import { NODE_HEIGHT, NODE_WIDTH, type Positions } from "../layout.ts";
import type { Graph, GraphNode } from "../model.ts";

export type DependencyFlowNode = Node<{ node: GraphNode }, "dependency">;

export function toFlowNodes({ nodes }: Graph, positions: Positions): DependencyFlowNode[] {
	return nodes.map((node) => ({
		id: node.id,
		type: "dependency",
		position: positions.get(node.id) ?? { x: 0, y: 0 },
		width: NODE_WIDTH,
		height: NODE_HEIGHT,
		data: { node },
		// The library puts `aria-roledescription` on a wrapper without role, which is invalid.
		domAttributes: { "aria-roledescription": undefined },
	}));
}

export function toFlowEdges({ edges }: Graph): Edge[] {
	return edges.map((edge) => ({
		id: edge.id,
		source: edge.from,
		target: edge.to,
		markerEnd: { type: MarkerType.ArrowClosed },
		style: edge.kind === "uses" ? { strokeDasharray: "6 4" } : undefined,
		// Decorative: the relation is given in text elsewhere.
		domAttributes: { "aria-hidden": true },
	}));
}
