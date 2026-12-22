/**
 * What the browser gets from `GET /api/snapshots/{id}` (ADR 0009). Types come from `src/api/schemas.gen.ts`
 * (ADR 0010, ADR 0012); only the runtime check is written by hand.
 */
import type { SnapshotOutput } from "../api/schemas.gen.ts";
import { type AnalysisFailure, isAnalysis } from "./contract.ts";

export type Snapshot = SnapshotOutput;

/** The ADR requires the front to check the form before any use: no path traversal. */
const SNAPSHOT_ID = /^[0-9a-f]{32}$/;

export const isSnapshotId = (value: unknown): value is string =>
	typeof value === "string" && SNAPSHOT_ID.test(value);

/** `status` and `code` are both absent when the back did not answer. */
export type SnapshotFailure = AnalysisFailure;

export type SnapshotResult =
	| {
			ok: true;
			snapshot: Snapshot;
			/** Configuration of the front server (`SNAPSHOT_CONTACT_EMAIL`); absent: nothing is shown. */
			contactEmail?: string;
	  }
	| { ok: false; failure: SnapshotFailure };

const isDate = (value: unknown) => typeof value === "string" && !Number.isNaN(Date.parse(value));

/** The envelope, then the document with the check of an analysis: it is the same document. */
export function isSnapshot(value: unknown): value is Snapshot {
	if (typeof value !== "object" || value === null) return false;
	const { id, createdAt, expiresAt, graph } = value as Record<string, unknown>;
	return isSnapshotId(id) && isDate(createdAt) && isDate(expiresAt) && isAnalysis(graph);
}

export type FailureKind = "not_found" | "unavailable" | "limited" | "failed";

/** Any answer that is not one of the three known ones is a failure to load. */
export function failureKind({ status, code }: SnapshotFailure): FailureKind {
	if (status === 404 && code === "snapshot_not_found") return "not_found";
	if (status === 503 && code === "snapshot_unavailable") return "unavailable";
	if (status === 429 && code === "rate_limited") return "limited";
	return "failed";
}
