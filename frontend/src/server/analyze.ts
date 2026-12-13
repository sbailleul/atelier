import { createServerFn } from "@tanstack/react-start";

import { parseRepoName } from "../analysis/repository.ts";
import { backendUrl } from "./backend-url.ts";
import { requestAnalysis } from "./request-analysis.ts";
import { currentVisitorAddress } from "./visitor-address.ts";

/**
 * Called by the browser once the result page is shown, never by a loader: neither server rendering
 * nor link preloading consumes anything (ADR 0005). `POST`, so the CSRF middleware of Start applies.
 *
 * Visitor address: `currentVisitorAddress()`, the address of the TCP connection unless
 * `CLIENT_IP_HEADER` names the header of the reverse proxy to read instead (ADR 0011). No other
 * header of the visitor is read nor forwarded.
 */
export const analyzeRepository = createServerFn({ method: "POST" })
	.validator((data: unknown) => {
		const repo = parseRepoName(data);
		if (!repo) throw new Error("Invalid repository");
		return repo;
	})
	.handler(({ data }) =>
		requestAnalysis({ baseUrl: backendUrl(), repo: data, peer: currentVisitorAddress() }),
	);
