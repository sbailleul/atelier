/** Call of the front server to the back (ADR 0005). Server only. */
import { isIP } from "node:net";

import type { AnalysisRequest, AnalysisResult } from "../analysis/contract.ts";
import { repositoryUrl } from "../analysis/repository.ts";
import { createAnalysis } from "../api/client.gen.server.ts";
import { AnalysisResponse } from "../api/schemas.gen.ts";

/** The back answers within 35 s at worst: ADR 0005 advises 40. */
export const BACKEND_TIMEOUT_MS = 40_000;

/**
 * Value of `X-Client-IP`. `peer` is the address of the connection received by the front server,
 * never a header sent by the visitor. Without a readable one, no header: the back then limits the
 * front as a single client.
 */
export function clientIpHeader(peer: string | undefined): Record<string, string> {
	// A link-local IPv6 address may carry a zone, which the back cannot read.
	const address = peer?.split("%")[0] ?? "";
	return isIP(address) ? { "X-Client-IP": address } : {};
}

/** `Retry-After` is a number of seconds in this contract. */
export function seconds(header: string | null): number | undefined {
	const value = header && /^\d{1,9}$/.test(header) ? Number(header) : 0;
	return value > 0 ? value : undefined;
}

type Options = {
	baseUrl: string;
	/** A validated `owner/repo`. */
	repo: string;
	peer: string | undefined;
	timeoutMs?: number;
};

/** One attempt, never retried. Of an error body, only `code` is kept: no text of the API. */
export async function requestAnalysis(options: Options): Promise<AnalysisResult> {
	const { baseUrl, repo, peer, timeoutMs = BACKEND_TIMEOUT_MS } = options;
	const request: AnalysisRequest = { repositoryUrl: repositoryUrl(repo) };
	let response;
	try {
		response = await createAnalysis(request, {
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
		const parsed = AnalysisResponse.safeParse(response.data);
		if (parsed.success) return { ok: true, analysis: parsed.data };
	}
	// Read from the raw body: `Problem.code` is a closed enumeration, an unknown code is relayed.
	const code = (response.data as { code?: unknown } | null | undefined)?.code;
	return {
		ok: false,
		failure: {
			// A 2xx that is not an analysis is a failure of the service.
			status: succeeded ? 500 : response.status,
			code: typeof code === "string" ? code : undefined,
			retryAfter: seconds(response.headers.get("retry-after")),
		},
	};
}
