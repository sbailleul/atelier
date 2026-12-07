import { describe, expect, it } from "vitest";

import { smallGraph } from "../lab/synthetic-graph.ts";
import { createNavigator } from "./navigation.ts";

const graph = smallGraph();
const move = createNavigator(graph);
const [ci, release, checkout, build, lint, loop] = graph.nodes.map((node) => node.id) as [
	string,
	string,
	string,
	string,
	string,
	string,
];

describe("roving focus", () => {
	it("goes down to the first child and back up", () => {
		expect(move(ci, "ArrowRight")).toBe(checkout);
		expect(move(checkout, "ArrowLeft")).toBe(ci);
		expect(move(ci, "ArrowLeft")).toBe(ci);
	});

	it("walks siblings in node order and stops at both ends", () => {
		expect(move(checkout, "ArrowDown")).toBe(build);
		expect(move(build, "ArrowDown", ci)).toBe(lint);
		expect(move(lint, "ArrowDown")).toBe(lint);
		expect(move(checkout, "ArrowUp")).toBe(checkout);
		expect(move(ci, "ArrowDown")).toBe(release);
	});

	it("keeps the parent the user came from", () => {
		expect(move(build, "ArrowLeft", release)).toBe(release);
		expect(move(build, "ArrowDown", release)).toBe(loop);
		expect(move(build, "ArrowLeft")).toBe(ci);
	});

	it("never moves onto itself through a self loop", () => {
		expect(move(loop, "ArrowRight")).toBe(loop);
		expect(move(loop, "ArrowLeft")).toBe(release);
	});

	it("reaches the first and last node", () => {
		expect(move(build, "Home")).toBe(ci);
		expect(move(ci, "End")).toBe(graph.nodes.at(-1)?.id);
	});
});
