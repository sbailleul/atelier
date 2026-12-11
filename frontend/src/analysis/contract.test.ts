import { expect, test } from "vitest";

import { isAnalysis } from "./contract.ts";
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
	expect(isAnalysis(of("o/r"))).toBe(true);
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
	expect(isAnalysis(received(path, value))).toBe(true);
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
	expect(isAnalysis(received(path, value))).toBe(false);
});
