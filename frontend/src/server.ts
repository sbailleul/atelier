import handler, { createServerEntry } from "@tanstack/react-start/server-entry";

import { warnWithoutContact } from "./server/snapshot-contact.ts";

// Once, when the server starts: the pages of a snapshot would show no removal contact.
warnWithoutContact();

export default createServerEntry({
	fetch: (request) => handler.fetch(request),
});
