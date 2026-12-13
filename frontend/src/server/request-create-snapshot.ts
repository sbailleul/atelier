/** Call of the front server to the back to create a snapshot (ADR 0009). Server only. */
import { isSnapshotReference, type ShareResult } from "../analysis/share.ts";
import { clientIpHeader, seconds } from "./request-analysis.ts";

/** Writing one file: short. The visitor waits 20 s at worst. */
export const CREATE_SNAPSHOT_TIMEOUT_MS = 15_000;

type Options = {
	baseUrl: string;
	/** A reference already checked against `^[0-9a-f]{32}$`. */
	analysisId: string;
	peer: string | undefined;
	timeoutMs?: number;
};

/**
 * One attempt, never retried: the visitor decides. `200` (link already created) and `201` are the
 * same answer. Of an error body, only `code` is kept. The identifiers are never logged: the link is
 * the only protection of a snapshot.
 */
export async function requestCreateSnapshot(options: Options): Promise<ShareResult> {
	const { baseUrl, analysisId, peer, timeoutMs = CREATE_SNAPSHOT_TIMEOUT_MS } = options;
	const signal = AbortSignal.timeout(timeoutMs);
	let response: Response;
	let body: unknown;
	try {
		response = await fetch(`${baseUrl}/api/snapshots`, {
			method: "POST",
			headers: { "Content-Type": "application/json", ...clientIpHeader(peer) },
			body: JSON.stringify({ analysisId }),
			redirect: "error",
			signal,
		});
		body = await response.json().catch((error: unknown) => {
			// A body cut by the timeout is an absence of answer; an unreadable one is not.
			if (signal.aborted) throw error;
			return undefined;
		});
	} catch {
		return { ok: false, failure: {} };
	}
	if (response.ok && isSnapshotReference(body)) return { ok: true, reference: body };
	const code = (body as { code?: unknown } | null | undefined)?.code;
	return {
		ok: false,
		failure: {
			// A success that is not a reference is a failure of the service.
			status: response.ok ? 500 : response.status,
			code: typeof code === "string" ? code : undefined,
			retryAfter: seconds(response.headers.get("retry-after")),
		},
	};
}
