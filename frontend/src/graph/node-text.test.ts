import { expect, test } from "vitest";

import { indexAnalysis } from "../analysis/dependency-tree.ts";
import { analysisOf, listedAnalysisOf } from "../analysis/fixtures.ts";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import { nodeText } from "./node-text.ts";

const analysis = listedAnalysisOf("o/r");
const index = indexAnalysis(analysis);
const of = (id: string, t = en) =>
	nodeText(
		t,
		analysis.nodes.find((node) => node.id === id)!,
		"o/r",
		index,
	);

test("an entry point says so, with its file", () => {
	expect(of("ci")).toMatchObject({
		kind: "Entry point",
		name: "Continuous integration",
		place: ".github/workflows/ci.yml",
		status: undefined,
		label: "Workflow Continuous integration, .github/workflows/ci.yml, entry point, analyzed",
	});
});

test("an entry point named after its file says the path once", () => {
	const unnamed = analysisOf("o/r", {
		nodes: [
			{
				id: "a",
				kind: "workflow",
				name: ".github/workflows/ci.yml",
				path: ".github/workflows/ci.yml",
				entrypoint: true,
				status: "analyzed",
			},
		],
		edges: [],
	});
	const text = nodeText(en, unnamed.nodes[0]!, "o/r", indexAnalysis(unnamed));
	expect(text.label).toBe("Workflow .github/workflows/ci.yml, entry point, analyzed");
});

test("a dependency gives its repository, version, callers and cycle", () => {
	expect(of("cache", fr)).toMatchObject({
		kind: "Action",
		place: "example-org/shared @v1",
		label:
			"Action example-org/shared/cache, version v1, appelé par 2 nœuds, analysé, Fait partie d'un cycle",
	});
	expect(of("setup").label).toBe(
		"Local action Set up the tools, ./.github/actions/setup, called by 3 nodes, analyzed, Part of a cycle",
	);
});

test("names every node with the title written on its card (WCAG 2.5.3)", () => {
	for (const node of analysis.nodes) {
		const { name, label } = of(node.id);
		expect(label).toContain(name);
	}
	expect(of("build").label).toBe(
		"Reusable workflow Shared build, example-org/shared/.github/workflows/build.yml, version v1, called by 1 node, analyzed",
	);
	// A title already part of the reference is not said twice.
	expect(of("cache").label).toMatch(/^Action example-org\/shared\/cache, version v1,/);
});

test("writes the status and its cause, never the color alone", () => {
	expect(of("gone", fr).status).toBe("Dépôt inaccessible");
	expect(of("gone", fr).label).toContain("non analysé : dépôt inaccessible (inexistant ou privé)");
	expect(of("image").status).toBe("Content not analyzed: container image");
	expect(of("image").label).toBe(
		"Container image docker://alpine:3, called by 1 node, content not analyzed: container image",
	);
	expect(of("build").kind).toBe("reusable");
});

test("a node that calls itself writes it", () => {
	const looping = analysisOf("o/r", {
		edges: [{ id: "self", from: "b", to: "b", kind: "uses", assumed: false, occurrences: [] }],
	});
	const text = nodeText(en, looping.nodes[1]!, "o/r", indexAnalysis(looping));
	expect(text.cycle).toBe("Cycle: calls itself");
	expect(text.label).toContain("Cycle: calls itself");
});
