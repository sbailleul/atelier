/** Shape of the screens of a snapshot that is not displayed, shared by both dictionaries. */
import type { FailureKind } from "../analysis/snapshot.ts";
import type { Retry } from "./errors.ts";

export type SnapshotFailureText = {
	title: string;
	heading: string;
	message: (retry: Retry) => string;
	action: string;
};

export type SnapshotFailureTexts = Record<FailureKind, SnapshotFailureText>;
