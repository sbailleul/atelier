import { createServerFn } from "@tanstack/react-start";
import { getRequestIP } from "@tanstack/react-start/server";

import { isSnapshotId } from "../analysis/snapshot.ts";
import { backendUrl } from "./backend-url.ts";
import { requestSnapshot } from "./request-snapshot.ts";
import { snapshotContactEmail } from "./snapshot-contact.ts";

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
			peer: getRequestIP(),
			contactEmail: snapshotContactEmail(),
		}),
	);
