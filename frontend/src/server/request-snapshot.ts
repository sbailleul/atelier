/** Call of the front server to the back for one snapshot (ADR 0009). Server only. */
import { isSnapshotId, type SnapshotResult } from "../analysis/snapshot.ts";
import { readSnapshot } from "../api/client.gen.server.ts";
import { Snapshot } from "../api/schemas.gen.ts";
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
	// The identifier goes into the path of the URL: checked again here, before any call.
	if (!isSnapshotId(id)) return { ok: false, failure: {} };
	let response;
	try {
		response = await readSnapshot(id, {
			baseUrl,
			headers: clientIpHeader(peer),
			signal: AbortSignal.timeout(timeoutMs),
		});
	} catch {
		return { ok: false, failure: {} };
	}
	const succeeded = response.status >= 200 && response.status < 300;
	if (succeeded) {
		// Only the success of the parse matters: its `issues` carry paths and values, never relayed.
		const parsed = Snapshot.safeParse(response.data);
		if (parsed.success && parsed.data.id === id) {
			return { ok: true, snapshot: parsed.data, contactEmail };
		}
	}
	// Read from the raw body: `Problem.code` is a closed enumeration, an unknown code is relayed.
	const code = (response.data as { code?: unknown } | null | undefined)?.code;
	return {
		ok: false,
		failure: {
			// A 2xx that is not the snapshot asked for is a failure of the service.
			status: succeeded ? 500 : response.status,
			code: typeof code === "string" ? code : undefined,
			retryAfter: seconds(response.headers.get("retry-after")),
		},
	};
}
