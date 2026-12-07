/// <reference types="node" />
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { denseGraph, layeredGraph, smallGraph } from "../lab/synthetic-graph.ts";
import { layoutGraph, NODE_HEIGHT, NODE_WIDTH, type Positions } from "./layout.ts";

function overlaps(positions: Positions): number {
	const boxes = [...positions.values()];
	let count = 0;
	for (let i = 0; i < boxes.length; i++) {
		for (let j = i + 1; j < boxes.length; j++) {
			const a = boxes[i]!;
			const b = boxes[j]!;
			if (Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < NODE_HEIGHT) count++;
		}
	}
	return count;
}

/** Same document, computed by a fresh Node process (ADR 0007: two processes). */
function layoutInAnotherProcess(factory: "smallGraph" | "layeredGraph"): unknown {
	const script = `
		import { ${factory} } from "./src/lab/synthetic-graph.ts";
		import { layoutGraph } from "./src/graph/layout.ts";
		process.stdout.write(JSON.stringify([...layoutGraph(${factory}())]));
	`;
	const root = fileURLToPath(new URL("../..", import.meta.url));
	const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
		cwd: root,
		encoding: "utf8",
	});
	return JSON.parse(output);
}

describe.each([
	["smallGraph", smallGraph],
	["layeredGraph", layeredGraph],
] as const)("layoutGraph of %s", (name, factory) => {
	const positions = layoutGraph(factory());

	it("places every node, without overlap, despite cycles", () => {
		expect(positions.size).toBe(factory().nodes.length);
		for (const { x, y } of positions.values()) {
			expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
		}
		expect(overlaps(positions)).toBe(0);
	});

	it("gives the same positions in another process", () => {
		expect(layoutInAnotherProcess(name)).toEqual([...positions]);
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
