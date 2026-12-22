import { expect, test } from "vitest";

import { AnalysisResponse } from "../api/schemas.gen.ts";
import { analysisOf, limitedAnalysisOf, listedAnalysisOf } from "./fixtures.ts";

/** As received: parsed JSON, free to depart from the types. */
const received = (path: (string | number)[], value: unknown) => {
	const analysis: unknown = JSON.parse(JSON.stringify(analysisOf("o/r")));
	let target = analysis as Record<string | number, unknown>;
	for (const key of path.slice(0, -1)) target = target[key] as typeof target;
	// `undefined` stands for an absent field.
	if (value === undefined) delete target[path.at(-1)!];
	else target[path.at(-1)!] = value;
	return analysis;
};

test.each([analysisOf, listedAnalysisOf, limitedAnalysisOf])("accepts %o", (of) => {
	expect(AnalysisResponse.safeParse(of("o/r")).success).toBe(true);
});

test.each<[string, (string | number)[], unknown]>([
	["an unknown node kind", ["nodes", 0, "kind"], "brand_new_kind"],
	["an unknown link kind", ["edges", 0, "kind"], "brand_new_kind"],
	["an unknown reason", ["nodes", 0, "reason"], "brand_new_reason"],
	["an unknown truncation cause", ["truncationCauses"], ["brand_new_limit"]],
	["an unknown issue code", ["issues"], [{ code: "brand_new_issue" }]],
	["an unknown provider", ["source", "provider"], "brand_new_provider"],
	["an unknown field", ["brandNewField"], true],
	["an analysisId", ["analysisId"], "0".repeat(32)],
	["a link without a listed occurrence", ["edges", 0, "occurrences"], []],
])("accepts %s", (_name, path, value) => {
	expect(AnalysisResponse.safeParse(received(path, value)).success).toBe(true);
});

test.each<[string, (string | number)[], unknown]>([
	["an unknown status", ["nodes", 0, "status"], "brand_new_status"],
	["an analysisId that is not a text", ["analysisId"], 1],
	["a document without issues", ["issues"], undefined],
	["an issue without code", ["issues"], [{ nodeId: "a" }]],
	["a source without provider", ["source", "provider"], undefined],
	["a link without occurrences", ["edges", 0, "occurrences"], undefined],
	["an occurrence without location", ["edges", 0, "occurrences"], [{}]],
])("refuses %s", (_name, path, value) => {
	expect(AnalysisResponse.safeParse(received(path, value)).success).toBe(false);
});

/**
 * What the generated schema refuses and the hand-written check accepted. A conforming back never
 * produces these (it validates its responses against the contract, formats included): each one
 * would become a 500 at the front. Whether to keep this strictness is left to the owner (ADR 0012).
 */
test.each<[string, (string | number)[], unknown]>([
	["a date without time", ["generatedAt"], "2026-12-23"],
	["a date without offset", ["generatedAt"], "2026-12-23T10:00:00"],
	["a date in another format", ["generatedAt"], "Dec 23 2026"],
	["a quota date that is not ISO 8601", ["quotaResetAt"], "tomorrow"],
	["a node url that is not a URL", ["nodes", 0, "url"], "not a url"],
	["an analysisId that is not 32 hexadecimal digits", ["analysisId"], "ABC"],
	["an omittedEdges of 0", ["nodes", 0, "omittedEdges"], 0],
	["an omittedEdges above 1000", ["nodes", 0, "omittedEdges"], 1001],
	["more than 1000 omitted edges", ["summary", "omitted", "edges"], 1001],
	[
		"more than 20 occurrences on a link",
		["edges", 0, "occurrences"],
		Array.from({ length: 21 }, () => ({ location: "a" })),
	],
	["more than 100 issues", ["issues"], Array.from({ length: 101 }, () => ({ code: "a" }))],
	["more than 300 nodes", ["nodes"], Array.from({ length: 301 }, () => analysisOf("o/r").nodes[0])],
])("refuses %s, which the hand-written check accepted", (_name, path, value) => {
	expect(AnalysisResponse.safeParse(received(path, value)).success).toBe(false);
});

test("drops the keys the contract does not know instead of relaying them", () => {
	const parsed = AnalysisResponse.safeParse(received(["brandNewField"], true));
	expect(parsed.success && "brandNewField" in parsed.data).toBe(false);
});
