/** Subset of the API contract used to draw the graph. No type of the rendering library here. */
export type GraphNode = {
	id: string;
	kind: string;
	name: string;
	version?: { requested?: string };
	entrypoint: boolean;
	status: "analyzed" | "not_analyzed" | "failed";
	reason?: string;
};

export type GraphEdge = {
	id: string;
	from: string;
	to: string;
	kind: string;
};

export type Graph = {
	nodes: readonly GraphNode[];
	edges: readonly GraphEdge[];
};
