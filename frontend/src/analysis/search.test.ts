import { describe, expect, test } from "vitest";

import { limitedAnalysisOf, listedAnalysisOf } from "./fixtures.ts";
import { type Criteria, isSearching, NO_CRITERIA, searchNodes, searchTypes } from "./search.ts";

const { nodes } = listedAnalysisOf("o/r");

const found = (criteria: Partial<Criteria>, among = nodes) =>
	searchNodes(among, "o/r", { ...NO_CRITERIA, ...criteria }).map((node) => node.id);

describe("the search of a node", () => {
	test("reads the name, the repository, the path and the version, without case", () => {
		expect(found({ text: "set UP the" })).toEqual(["setup"]);
		expect(found({ text: "o/r/.github/actions" })).toEqual(["setup"]);
		expect(found({ text: "release.yml" })).toEqual(["release"]);
		expect(found({ text: "shared/cache@v1" })).toEqual(["cache"]);
		expect(found({ text: "docker://" })).toEqual(["image"]);
	});

	test("asks for every word, wherever each one is", () => {
		expect(found({ text: "  shared   broken " })).toEqual(["broken"]);
		expect(found({ text: "shared release" })).toEqual([]);
	});

	test("ignores accents", () => {
		const accented = [{ ...nodes[0]!, name: "Déploiement" }];
		expect(found({ text: "deploiement" }, accented)).toEqual(["ci"]);
		expect(found({ text: "DÉPLOI" }, accented)).toEqual(["ci"]);
	});

	test("keeps the order of the nodes", () => {
		expect(found({ text: "o/r" })).toEqual(["ci", "release", "setup"]);
	});

	test("filters by type, entry points apart from reusable workflows", () => {
		expect(found({ type: "entryPoint" })).toEqual(["ci", "release"]);
		expect(found({ type: "reusableWorkflow" })).toEqual(["build"]);
		expect(found({ type: "localAction" })).toEqual(["setup"]);
		expect(found({ type: "localAction", text: "cache" })).toEqual([]);
	});

	test("keeps what is marked as limited, omitted dependencies included, images excluded", () => {
		const limited = limitedAnalysisOf("o/r").nodes;
		const ids = found({ limitedOnly: true }, limited);
		expect(ids).toContain("ci");
		expect(ids).toContain("partial");
		expect(ids).toContain("private");
		expect(ids).not.toContain("image");
		expect(ids).toHaveLength(limited.length - 1);
	});

	test("only offers the types of the result", () => {
		expect(searchTypes(nodes.slice(0, 3), "o/r")).toEqual(["entryPoint", "localAction"]);
	});

	test("is idle until a criterion is given", () => {
		expect(isSearching({ ...NO_CRITERIA, text: "  " })).toBe(false);
		expect(isSearching({ ...NO_CRITERIA, limitedOnly: true })).toBe(true);
		expect(isSearching({ ...NO_CRITERIA, type: "action" })).toBe(true);
	});
});
