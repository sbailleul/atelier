import { expect, test } from "vitest";

import { SnapshotReference } from "../api/schemas.gen.ts";
import { isAnalysisId, shareFailureKind, snapshotAddress } from "./share.ts";

const ID = "0123456789abcdef0123456789abcdef";

test.each([
	[{ status: 404, code: "analysis_expired" }, "stale"],
	[{ status: 429, code: "rate_limited" }, "limited"],
	[{ status: 503, code: "snapshot_storage_full" }, "full"],
	[{ status: 500, code: "internal_error" }, "error"],
	[{ status: 400, code: "invalid_request" }, "error"],
	[{ status: 500, code: "brand_new_code" }, "error"],
	// A known code on another status is not that answer.
	[{ status: 500, code: "analysis_expired" }, "error"],
	[{ status: 404 }, "error"],
	[{}, "error"],
] as const)("%o is %s", (failure, kind) => {
	expect(shareFailureKind(failure)).toBe(kind);
});

test("the link is the origin, /s/ and the identifier: no language, no view", () => {
	expect(snapshotAddress("https://chara.example.test", ID)).toBe(
		`https://chara.example.test/s/${ID}`,
	);
});

test("an analysis reference has the form of an identifier", () => {
	expect(isAnalysisId(ID)).toBe(true);
	expect(isAnalysisId(ID.toUpperCase())).toBe(false);
	expect(isAnalysisId("../etc/passwd")).toBe(false);
	expect(isAnalysisId(undefined)).toBe(false);
});

const reference = {
	id: ID,
	createdAt: "2026-12-10T14:00:00Z",
	expiresAt: "2027-03-10T14:00:00Z",
};

const parse = (value: unknown) => SnapshotReference.safeParse(value).success;

test("a reference needs an identifier and two dates", () => {
	expect(parse(reference)).toBe(true);
	expect(parse({ ...reference, extra: 1 })).toBe(true);
	expect(parse({ ...reference, id: "nope" })).toBe(false);
	expect(parse({ ...reference, id: ID.toUpperCase() })).toBe(false);
	expect(parse({ ...reference, expiresAt: "soon" })).toBe(false);
	expect(parse({ id: ID })).toBe(false);
	expect(parse(null)).toBe(false);
});

// Tolerance of the generated schema, compared with the hand-written check it replaces (ADR 0012).
test("a key unknown to the contract is accepted and dropped", () => {
	const parsed = SnapshotReference.safeParse({ ...reference, extra: 1 });
	expect(parsed.success).toBe(true);
	expect(parsed.data).toStrictEqual(reference);
});

test.each([
	["a date without offset", "2026-12-10T14:00:00"],
	["a date that is only a day", "2026-12-10"],
])("%s is refused, unlike the old check (Date.parse accepted it)", (_name, date) => {
	expect(SnapshotReference.safeParse({ ...reference, createdAt: date }).success).toBe(false);
});

test("a date with a numeric offset is accepted", () => {
	expect(
		SnapshotReference.safeParse({ ...reference, createdAt: "2026-12-10T14:00:00+01:00" }).success,
	).toBe(true);
});
