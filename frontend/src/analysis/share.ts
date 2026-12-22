/**
 * What the browser gets from `POST /api/snapshots` (ADR 0009). Types come from `src/api/schemas.gen.ts`
 * (ADR 0010, ADR 0012); the runtime check is the `SnapshotReference` schema.
 */
import type { SnapshotReferenceOutput } from "../api/schemas.gen.ts";
import type { AnalysisFailure } from "./contract.ts";
import { isSnapshotId } from "./snapshot.ts";

export type SnapshotReference = SnapshotReferenceOutput;

/** Days a link lives: the API does not say before the creation, the front states it (ADR 0009). */
export const SHARE_DAYS = 90;

/** Above the 15 s the front server gives the back. */
export const SHARE_BROWSER_TIMEOUT_MS = 20_000;

/** An analysis reference has the form of a snapshot identifier: 128 bits in hexadecimal. */
export const isAnalysisId = isSnapshotId;

export type ShareResult =
	| { ok: true; reference: SnapshotReference }
	| { ok: false; failure: AnalysisFailure };

/** Asks for the link of an analysis; the answer says what happened, never throws. */
export type CreateLink = (analysisId: string, signal: AbortSignal) => Promise<ShareResult>;

export type ShareFailureKind = "stale" | "limited" | "full" | "error";

/** Any answer that is not one of the three known ones is a failure to create. */
export function shareFailureKind({ status, code }: AnalysisFailure): ShareFailureKind {
	if (status === 404 && code === "analysis_expired") return "stale";
	if (status === 429 && code === "rate_limited") return "limited";
	if (status === 503 && code === "snapshot_storage_full") return "full";
	return "error";
}

/** Absolute, without language or view: the address of the page, built from its own origin. */
export const snapshotAddress = (origin: string, id: string) => `${origin}/s/${id}`;
