import { getRequestHeader, getRequestIP } from "@tanstack/react-start/server";

import { clientIpHeaderName, visitorAddress } from "./client-address.ts";

/** Address of the visitor of the current request, for the three server functions (server only). */
export function currentVisitorAddress(): string | undefined {
	return visitorAddress({
		peer: getRequestIP(),
		headerName: clientIpHeaderName(),
		header: (name) => getRequestHeader(name),
	});
}
