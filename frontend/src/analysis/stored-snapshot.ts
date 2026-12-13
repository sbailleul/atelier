/// <reference types="node" />
/** For the tests only: the snapshot of format 1 that the back stores, as the API returns it. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The file the tests of the back read too (ADR 0009): both sides agree on the same document. */
const stored = JSON.parse(
	readFileSync(
		fileURLToPath(new URL("../../../backend/tests/fixtures/snapshot-v1.json", import.meta.url)),
		"utf8",
	),
) as { createdAt: string; expiresAt: string; graph: unknown };

/** The envelope without `formatVersion` and `repositories`, which the API does not return. */
export const readFromFixture = (id = "0123456789abcdef0123456789abcdef") => ({
	id,
	createdAt: stored.createdAt,
	expiresAt: stored.expiresAt,
	graph: stored.graph,
});
