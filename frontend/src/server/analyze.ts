import { createServerFn } from "@tanstack/react-start";
import { getRequestIP } from "@tanstack/react-start/server";

import { parseRepoName } from "../analysis/repository.ts";
import { backendUrl } from "./backend-url.ts";
import { requestAnalysis } from "./request-analysis.ts";

/**
 * Called by the browser once the result page is shown, never by a loader: neither server rendering
 * nor link preloading consumes anything (ADR 0005). `POST`, so the CSRF middleware of Start applies.
 *
 * Visitor address: `getRequestIP()` without `xForwardedFor`, so the address of the TCP connection.
 * No header of the visitor is read nor forwarded. Limit, as long as no hosting is chosen: behind a
 * reverse proxy, a CDN or a port mapping, that address is the intermediary's, and all visitors who
 * come through it share one rate limit. Reading a forwarding header is only safe once we know which
 * proxy writes it and that nobody can reach the front around it.
 */
export const analyzeRepository = createServerFn({ method: "POST" })
	.validator((data: unknown) => {
		const repo = parseRepoName(data);
		if (!repo) throw new Error("Invalid repository");
		return repo;
	})
	.handler(({ data }) =>
		requestAnalysis({ baseUrl: backendUrl(), repo: data, peer: getRequestIP() }),
	);
