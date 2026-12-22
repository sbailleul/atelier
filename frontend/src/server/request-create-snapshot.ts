/** Call of the front server to the back to create a snapshot (ADR 0009). Server only. */
import type { ShareResult } from "../analysis/share.ts";
import { createSnapshot } from "../api/client.gen.server.ts";
import { SnapshotReference } from "../api/schemas.gen.ts";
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
	let response;
	try {
		response = await createSnapshot(
			{ analysisId },
			{
				baseUrl,
				headers: clientIpHeader(peer),
				signal: AbortSignal.timeout(timeoutMs),
			},
		);
	} catch {
		return { ok: false, failure: {} };
	}
	const succeeded = response.status >= 200 && response.status < 300;
	if (succeeded) {
		// Only the success of the parse matters: its `issues` carry paths and values, never relayed.
		const parsed = SnapshotReference.safeParse(response.data);
		if (parsed.success) return { ok: true, reference: parsed.data };
	}
	// Read from the raw body: `Problem.code` is a closed enumeration, an unknown code is relayed.
	const code = (response.data as { code?: unknown } | null | undefined)?.code;
	return {
		ok: false,
		failure: {
			// A 2xx that is not a reference is a failure of the service.
			status: succeeded ? 500 : response.status,
			code: typeof code === "string" ? code : undefined,
			retryAfter: seconds(response.headers.get("retry-after")),
		},
	};
}
