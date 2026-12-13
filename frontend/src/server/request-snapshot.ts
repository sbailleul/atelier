/** Call of the front server to the back for one snapshot (ADR 0009). Server only. */
import { isSnapshot, type SnapshotResult } from "../analysis/snapshot.ts";
import { clientIpHeader, seconds } from "./request-analysis.ts";

/** The back verifies for 20 s at worst; the visitor is told 30 s. */
export const SNAPSHOT_TIMEOUT_MS = 30_000;

type Options = {
	baseUrl: string;
	/** An identifier already checked against `^[0-9a-f]{32}$`. */
	id: string;
	peer: string | undefined;
	contactEmail?: string;
	timeoutMs?: number;
};

/**
 * One attempt, never retried. Of an error body, only `code` is kept. The identifier is the only
 * protection of the link: it is never logged.
 */
export async function requestSnapshot(options: Options): Promise<SnapshotResult> {
	const { baseUrl, id, peer, contactEmail, timeoutMs = SNAPSHOT_TIMEOUT_MS } = options;
	const signal = AbortSignal.timeout(timeoutMs);
	let response: Response;
	let body: unknown;
	try {
		response = await fetch(`${baseUrl}/api/snapshots/${id}`, {
			headers: clientIpHeader(peer),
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
	if (response.ok && isSnapshot(body) && body.id === id) {
		return { ok: true, snapshot: body, contactEmail };
	}
	const code = (body as { code?: unknown } | null | undefined)?.code;
	return {
		ok: false,
		failure: {
			// A 200 that is not the snapshot asked for is a failure of the service.
			status: response.ok ? 500 : response.status,
			code: typeof code === "string" ? code : undefined,
			retryAfter: seconds(response.headers.get("retry-after")),
		},
	};
}
