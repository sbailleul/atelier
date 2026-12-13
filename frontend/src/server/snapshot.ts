import { createServerFn } from "@tanstack/react-start";

import { isAnalysisId } from "../analysis/share.ts";
import { isSnapshotId } from "../analysis/snapshot.ts";
import { backendUrl } from "./backend-url.ts";
import { requestCreateSnapshot } from "./request-create-snapshot.ts";
import { requestSnapshot } from "./request-snapshot.ts";
import { snapshotContactEmail } from "./snapshot-contact.ts";
import { currentVisitorAddress } from "./visitor-address.ts";

/**
 * Called by the browser once the snapshot page is shown, never by a loader: a robot without
 * JavaScript or a link preview consumes nothing (ADR 0009). `POST`, so the CSRF middleware of Start
 * applies. Visitor address: see `analyzeRepository`.
 */
export const readSnapshot = createServerFn({ method: "POST" })
	.validator((data: unknown) => {
		if (!isSnapshotId(data)) throw new Error("Invalid snapshot identifier");
		return data;
	})
	.handler(({ data }) =>
		requestSnapshot({
			baseUrl: backendUrl(),
			id: data,
			peer: currentVisitorAddress(),
			contactEmail: snapshotContactEmail(),
		}),
	);

/**
 * Called by the browser when the visitor asks for a link, never by a loader. The browser only
 * sends the reference of the analysis: the document is the one the back wrote itself (ADR 0009).
 * `POST`, so the CSRF middleware of Start applies. Visitor address: see `analyzeRepository`.
 */
export const createSnapshot = createServerFn({ method: "POST" })
	.validator((data: unknown) => {
		if (!isAnalysisId(data)) throw new Error("Invalid analysis reference");
		return data;
	})
	.handler(({ data }) =>
		requestCreateSnapshot({
			baseUrl: backendUrl(),
			analysisId: data,
			peer: currentVisitorAddress(),
		}),
	);
