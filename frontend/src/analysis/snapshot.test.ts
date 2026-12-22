import { expect, test } from "vitest";

import { Snapshot } from "../api/schemas.gen.ts";
import { analysisOf, snapshotOf } from "./fixtures.ts";
import { failureKind, isSnapshotId } from "./snapshot.ts";
import { readFromFixture } from "./stored-snapshot.ts";

const ID = "0123456789abcdef0123456789abcdef";

test("the snapshot of format 1 stored by the back is a snapshot for the front", () => {
	const snapshot = readFromFixture();
	expect(Snapshot.safeParse(snapshot).success).toBe(true);
	expect(JSON.stringify(snapshot)).not.toContain("analysisId");
});

test.each([
	["without a document", { ...readFromFixture(), graph: undefined }],
	["with a document of another version", { ...readFromFixture(), graph: { schemaVersion: 2 } }],
	["without an expiry", { ...readFromFixture(), expiresAt: undefined }],
	["with an expiry that is not a date", { ...readFromFixture(), expiresAt: "soon" }],
	["with a malformed identifier", readFromFixture("../etc/passwd")],
	["that is not an object", "snapshot"],
	["that is null", null],
])("a snapshot %s is refused", (_name, value) => {
	expect(Snapshot.safeParse(value).success).toBe(false);
});

test("a snapshot written without a field added since is read", () => {
	const { graph } = snapshotOf(ID, analysisOf("o/r"));
	// Fields that were added after format 1 are optional in the contract.
	const { quotaResetAt: _quota, ...older } = graph as typeof graph & { quotaResetAt?: string };
	expect(Snapshot.safeParse(snapshotOf(ID, older)).success).toBe(true);
});

// Tolerance of the generated schema, compared with the hand-written check it replaces (ADR 0012).
test("keys unknown to the contract are accepted and dropped", () => {
	const snapshot = { ...snapshotOf(ID, analysisOf("o/r")), added: 1 };
	const parsed = Snapshot.safeParse(snapshot);
	expect(parsed.success).toBe(true);
	expect(parsed.data).not.toHaveProperty("added");
});

test("a value of an open list that the contract does not know is accepted", () => {
	const snapshot = snapshotOf(ID, analysisOf("o/r"));
	const withIssue = {
		...snapshot,
		graph: { ...snapshot.graph, issues: [{ code: "brand_new" }] },
	};
	expect(Snapshot.safeParse(withIssue).success).toBe(true);
});

test.each([
	["a date without offset", "2026-12-10T14:00:00"],
	["a date that is only a day", "2026-12-10"],
])("%s is refused, unlike the old check (Date.parse accepted it)", (_name, date) => {
	expect(Snapshot.safeParse({ ...readFromFixture(), createdAt: date }).success).toBe(false);
});

test("a date with a numeric offset is accepted", () => {
	expect(
		Snapshot.safeParse({ ...readFromFixture(), createdAt: "2026-12-10T14:00:00+01:00" }).success,
	).toBe(true);
});

test.each([
	["0123456789abcdef0123456789abcdef", true],
	["0123456789ABCDEF0123456789ABCDEF", false],
	["0123456789abcdef0123456789abcde", false],
	["0123456789abcdef0123456789abcdef0", false],
	["0123456789abcdef0123456789abcdeg", false],
	["../0123456789abcdef0123456789ab", false],
	["", false],
	[undefined, false],
	[42, false],
])("the identifier %j is valid: %s", (value, valid) => {
	expect(isSnapshotId(value)).toBe(valid);
});

test.each([
	[{ status: 404, code: "snapshot_not_found" }, "not_found"],
	[{ status: 503, code: "snapshot_unavailable", retryAfter: 60 }, "unavailable"],
	[{ status: 429, code: "rate_limited", retryAfter: 60 }, "limited"],
	[{}, "failed"],
	[{ status: 500, code: "internal_error" }, "failed"],
	[{ status: 500, code: "brand_new_code" }, "failed"],
	[{ status: 404 }, "failed"],
	[{ status: 503, code: "busy" }, "failed"],
	[{ status: 404, code: "repository_not_found" }, "failed"],
] as const)("the failure %o is %s", (failure, kind) => {
	expect(failureKind(failure)).toBe(kind);
});
