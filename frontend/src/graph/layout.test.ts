/// <reference types="node" />
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import ELK from "elkjs/lib/elk.bundled.js";
import { describe, expect, it } from "vitest";

import {
	type Heights,
	LAYOUT_OPTIONS,
	layoutGraph,
	MIN_NODE_HEIGHT,
	NODE_WIDTH,
	type Positions,
	toElkGraph,
} from "./layout.ts";
import type { Graph } from "./model.ts";
import { denseGraph, layeredGraph, smallGraph } from "./synthetic-graph.ts";

const elk = new ELK();
const layout = (graph: Graph, heights: Heights = new Map()) =>
	layoutGraph(graph, heights, (input) => elk.layout(input));

/** Heights that differ from a node to another, as texts of different lengths give. */
const uneven = (graph: Graph) =>
	new Map(graph.nodes.map((node, i) => [node.id, MIN_NODE_HEIGHT + (i % 4) * 24]));

function overlaps(positions: Positions, heights: Heights): number {
	const boxes = [...positions].map(([id, at]) => ({
		...at,
		height: heights.get(id) ?? MIN_NODE_HEIGHT,
	}));
	let count = 0;
	for (let i = 0; i < boxes.length; i++) {
		for (let j = i + 1; j < boxes.length; j++) {
			const a = boxes[i]!;
			const b = boxes[j]!;
			const apart =
				Math.abs(a.x - b.x) >= NODE_WIDTH || a.y + a.height <= b.y || b.y + b.height <= a.y;
			if (!apart) count++;
		}
	}
	return count;
}

/** Same document, computed by a fresh Node process (ADR 0007: two processes). */
function layoutInAnotherProcess(factory: "smallGraph" | "layeredGraph"): unknown {
	const script = `
		import ELK from "elkjs/lib/elk.bundled.js";
		import { layoutGraph } from "./src/graph/layout.ts";
		import { ${factory} } from "./src/graph/synthetic-graph.ts";
		const elk = new ELK();
		const positions = await layoutGraph(${factory}(), new Map(), (graph) => elk.layout(graph));
		process.stdout.write(JSON.stringify([...positions]));
	`;
	const root = fileURLToPath(new URL("../..", import.meta.url));
	const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
		cwd: root,
		encoding: "utf8",
	});
	return JSON.parse(output);
}

it("keeps the settings of ADR 0007, with a seed that is not random", () => {
	expect(LAYOUT_OPTIONS).toEqual({
		"elk.algorithm": "layered",
		"elk.direction": "RIGHT",
		"elk.spacing.nodeNode": "16",
		"elk.layered.spacing.nodeNodeBetweenLayers": "64",
		"elk.edgeRouting": "POLYLINE",
		"elk.layered.thoroughness": "1",
		"elk.randomSeed": "1",
	});
});

it("gives the engine the nodes and links in the order of the contract", () => {
	const graph = smallGraph();
	const { children, edges } = toElkGraph(graph);
	expect(children!.map((child) => child.id)).toEqual(graph.nodes.map((node) => node.id));
	expect(edges!.map((edge) => edge.id)).toEqual(graph.edges.map((edge) => edge.id));
});

describe.each([
	["smallGraph", smallGraph],
	["layeredGraph", layeredGraph],
] as const)("the layout of %s", (name, factory) => {
	it("places every node, without overlap, despite cycles and uneven heights", async () => {
		const graph = factory();
		const heights = uneven(graph);
		const positions = await layout(graph, heights);
		expect(positions.size).toBe(graph.nodes.length);
		for (const { x, y } of positions.values()) {
			expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
		}
		expect(overlaps(positions, heights)).toBe(0);
	}, 30_000);

	it("gives the same positions again and in another process", async () => {
		const positions = [...(await layout(factory()))];
		expect([...(await layout(factory()))]).toEqual(positions);
		expect(layoutInAnotherProcess(name)).toEqual(positions);
	}, 30_000);
});

describe("synthetic documents", () => {
	it("reach the bounds of ADR 0005, with cycles", () => {
		for (const { nodes, edges } of [layeredGraph(), denseGraph()]) {
			expect(nodes).toHaveLength(300);
			expect(edges).toHaveLength(1000);
			const index = new Map(nodes.map((node, position) => [node.id, position]));
			expect(edges.some((e) => index.get(e.to)! <= index.get(e.from)!)).toBe(true);
		}
	});

	it("keep the breadth-first node order of the contract", () => {
		for (const { nodes, edges } of [smallGraph(), layeredGraph(), denseGraph()]) {
			const queue = nodes.filter((node) => node.entrypoint).map((node) => node.id);
			const seen = new Set(queue);
			const index = new Map(nodes.map((node, position) => [node.id, position]));
			for (const from of queue) {
				const targets = edges
					.filter((edge) => edge.from === from)
					.map((edge) => edge.to)
					.toSorted((a, b) => index.get(a)! - index.get(b)!);
				for (const to of targets) {
					if (!seen.has(to)) {
						seen.add(to);
						queue.push(to);
					}
				}
			}
			expect(queue).toEqual(nodes.map((node) => node.id));
		}
	});
});
