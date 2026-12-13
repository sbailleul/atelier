/**
 * Scenarios of the creation of a link, shared by the fake back and the tests. The owner of the
 * repository picks the scenario (`share`, `share-expired`…); the first four characters of the
 * `analysisId` that the fake back issues carry it to `POST /api/snapshots`.
 */
import { createHash } from "node:crypto";

export const SHARE_SCENARIOS: Record<string, string> = {
	share: "0001",
	"share-again": "0002",
	"share-expired": "0003",
	"share-limited": "0004",
	"share-limited-late": "0005",
	"share-limited-bare": "0006",
	"share-full": "0007",
	"share-error": "0008",
	"share-flaky": "0009",
	"share-slow": "000a",
	"share-partial": "000b",
	"share-drop": "000c",
	"share-novel": "000d",
};

/** The reference of the analysis of `repo`, of its own for each test. */
export function analysisIdOf(repo: string) {
	const [owner = ""] = repo.split("/");
	const scenario = SHARE_SCENARIOS[owner];
	if (!scenario) return undefined;
	return `${scenario}${createHash("sha256").update(repo).digest("hex").slice(0, 28)}`;
}

/** The identifier of the snapshot created for an analysis: it opens on the fake back too. */
export const snapshotIdOf = (analysisId: string) => `0001${analysisId.slice(4)}`;
