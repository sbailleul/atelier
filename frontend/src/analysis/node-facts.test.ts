import { describe, expect, test } from "vitest";

import { listedAnalysisOf } from "./fixtures.ts";
import { githubUrl, label, nodeOrigin, nodeType, reference, shortStatus } from "./node-facts.ts";

const REPO = "o/r";
const { nodes } = listedAnalysisOf(REPO);
const node = (id: string) => nodes.find((candidate) => candidate.id === id)!;

test.each([
	["ci", "reusableWorkflow", "local", "./.github/workflows/ci.yml", undefined],
	["setup", "localAction", undefined, "./.github/actions/setup", undefined],
	[
		"build",
		"reusableWorkflow",
		"external",
		"example-org/shared/.github/workflows/build.yml@v1",
		undefined,
	],
	["cache", "action", "external", "example-org/shared/cache@v1", undefined],
	["image", "containerImage", undefined, "docker://alpine:3", "containerImage"],
	["gone", "action", "external", "example-org/shared/gone@v1", "repository_not_found"],
	["broken", "action", "external", "example-org/shared/broken@v1", "unreadable"],
	["odd", "unknownType", undefined, "${{ matrix.action }}", "invalid_reference"],
	["deep", "action", "external", "example-org/shared/deep@v1", "depth_limit"],
	["next", "other", "external", "example-org/shared/next@v1", "unknown"],
] as const)("describes %s", (id, type, origin, written, status) => {
	expect(nodeType(node(id), REPO)).toBe(type);
	expect(nodeOrigin(node(id), REPO)).toBe(origin);
	expect(reference(node(id), REPO)).toBe(written);
	expect(shortStatus(node(id))).toBe(status);
});

test("an entry point is known by its name, a dependency by its reference", () => {
	expect(label(node("ci"), REPO)).toBe("Continuous integration");
	expect(label(node("setup"), REPO)).toBe("./.github/actions/setup");
});

// The back gives an empty `path` and the `name:` of `action.yml` for an action at the root.
test("writes an action at the root of its repository by its reference", () => {
	const root = { ...node("cache"), name: "Cache", path: "", namespace: "example-org/cache" };
	expect(reference(root, REPO)).toBe("example-org/cache@v1");
	expect(reference({ ...root, namespace: REPO, version: undefined }, REPO)).toBe("./");
});

test("recognizes the analyzed repository whatever its case", () => {
	expect(nodeType(node("setup"), "O/R")).toBe("localAction");
});

describe("links to GitHub", () => {
	test("keeps a page of github.com over HTTPS", () => {
		expect(githubUrl("https://github.com/o/r/tree/main")).toBe("https://github.com/o/r/tree/main");
	});

	test.each([
		undefined,
		"",
		"javascript:alert(1)",
		"data:text/html,x",
		"http://github.com/o/r",
		"https://github.com.example.test/o/r",
		"https://github.com@example.test/o/r",
		"https://example.test/https://github.com/o/r",
		"https://gist.github.com/o",
		"https://user:secret@github.com/o/r",
		"https://github.com:8443/o/r",
		"//github.com/o/r",
		"/o/r",
	])("refuses %s", (url) => {
		expect(githubUrl(url)).toBeUndefined();
	});
});
