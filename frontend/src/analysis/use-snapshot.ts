import { useCallback, useEffect, useState } from "react";

import type { SnapshotResult } from "./snapshot.ts";

/** Above the 30 s the front server gives the back. */
export const SNAPSHOT_BROWSER_TIMEOUT_MS = 35_000;

export type ReadSnapshot = (id: string, signal: AbortSignal) => Promise<SnapshotResult>;

type Answer = { key: string; result: SnapshotResult; receivedAt: number };

/**
 * Reads the snapshot once the page is shown, and again at every opening of the page: nothing is
 * kept from one visit of the page to the next (ADR 0009). A change of language does not read it
 * again. `retry` reads it again at the same address, through the loading state.
 */
export function useSnapshot(
	id: string,
	read: ReadSnapshot,
	timeoutMs = SNAPSHOT_BROWSER_TIMEOUT_MS,
) {
	const [attempt, setAttempt] = useState(0);
	const [answer, setAnswer] = useState<Answer>();
	const key = `${id}:${attempt}`;

	useEffect(() => {
		const controller = new AbortController();
		const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]);
		const settle = (result: SnapshotResult) => {
			if (!controller.signal.aborted) setAnswer({ key, result, receivedAt: Date.now() });
		};
		read(id, signal).then(settle, () => settle({ ok: false, failure: {} }));
		return () => controller.abort();
	}, [id, key, read, timeoutMs]);

	const retry = useCallback(() => setAttempt((count) => count + 1), []);
	// An answer of an earlier attempt is not the one awaited: loading.
	return { answer: answer?.key === key ? answer : undefined, retry };
}
