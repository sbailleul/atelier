import { expect, test } from "vitest";

import { isAnalysisId, isSnapshotReference, shareFailureKind, snapshotAddress } from "./share.ts";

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
	expect(snapshotAddress("https://atelier.example.test", ID)).toBe(
		`https://atelier.example.test/s/${ID}`,
	);
});

test("an analysis reference has the form of an identifier", () => {
	expect(isAnalysisId(ID)).toBe(true);
	expect(isAnalysisId(ID.toUpperCase())).toBe(false);
	expect(isAnalysisId("../etc/passwd")).toBe(false);
	expect(isAnalysisId(undefined)).toBe(false);
});

test("a reference needs an identifier and two dates", () => {
	const reference = {
		id: ID,
		createdAt: "2026-12-10T14:00:00Z",
		expiresAt: "2027-03-10T14:00:00Z",
	};
	expect(isSnapshotReference(reference)).toBe(true);
	expect(isSnapshotReference({ ...reference, extra: 1 })).toBe(true);
	expect(isSnapshotReference({ ...reference, id: "nope" })).toBe(false);
	expect(isSnapshotReference({ ...reference, expiresAt: "soon" })).toBe(false);
	expect(isSnapshotReference({ id: ID })).toBe(false);
	expect(isSnapshotReference(null)).toBe(false);
});
