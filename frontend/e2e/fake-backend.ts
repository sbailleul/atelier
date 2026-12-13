/**
 * Stand-in for the back, for the end-to-end tests: no GitHub, no quota. The owner of the requested
 * repository picks the scenario, its name isolates a test from the others.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import type { components } from "../src/analysis/api.gen.ts";
import {
	analysisOf,
	graphAnalysisOf,
	limitedAnalysisOf,
	listedAnalysisOf,
	snapshotOf,
} from "../src/analysis/fixtures.ts";
import { denseGraph, layeredGraph, smallGraph } from "../src/graph/synthetic-graph.ts";
import { analysisIdOf, snapshotIdOf } from "./share-scenarios.ts";

export const FAKE_PORT = 4599;

/** Synthetic documents: ids with `/`, `@` and `:`, and the bounds of ADR 0005. */
const graphs: Partial<Record<string, typeof smallGraph>> = {
	small: smallGraph,
	large: () => layeredGraph(),
	dense: () => denseGraph(),
};

/** Text of the API: the tests check that it never reaches the screen. */
const API_TITLE = "Upstream title";

type Problem = components["schemas"]["Problem"];
/** `brand_new_code` stands for a code this front does not know yet. */
type Code = Problem["code"] | "brand_new_code";

const problems: Record<string, [status: number, code: Code, retryAfter?: number]> = {
	missing: [404, "repository_not_found"],
	denied: [502, "provider_access_denied"],
	empty: [422, "no_workflows"],
	"rate-limited": [429, "rate_limited", 360],
	"rate-bare": [429, "rate_limited"],
	quota: [503, "provider_quota_exhausted", 3600],
	"quota-bare": [503, "provider_quota_exhausted"],
	busy: [503, "busy", 10],
	"busy-bare": [503, "busy"],
	timeout: [504, "analysis_timeout"],
	github: [502, "provider_error"],
	refused: [400, "invalid_request"],
	boom: [500, "internal_error"],
	novel: [500, "brand_new_code"],
};

const calls = new Map<string, IncomingMessage["headers"][]>();
const held = new Map<string, (() => void)[]>();

function send(response: ServerResponse, status: number, body: unknown, headers = {}) {
	response.writeHead(status, { "content-type": "application/json", ...headers });
	response.end(JSON.stringify(body));
}

function analyze(repo: string, response: ServerResponse) {
	const [owner = ""] = repo.split("/");
	const problem = problems[owner];
	const graph = graphs[owner];
	const analysisId = analysisIdOf(repo);
	if (analysisId && owner === "share-partial") {
		const summary = {
			workflows: 1,
			dependencies: 1,
			missing: 2,
			omitted: { entrypoints: 0, dependencies: 0, edges: 0 },
		};
		send(
			response,
			200,
			analysisOf(repo, { analysisId, truncated: true, truncationCauses: ["timeout"], summary }),
		);
	} else if (analysisId) {
		send(response, 200, analysisOf(repo, { analysisId }));
	} else if (graph) {
		send(response, 200, graphAnalysisOf(repo, graph()));
	} else if (problem) {
		const [status, code, retryAfter] = problem;
		const headers = retryAfter ? { "retry-after": String(retryAfter) } : {};
		const body: Omit<Problem, "code"> & { code: Code } = { title: API_TITLE, status, code };
		send(response, status, body, headers);
	} else if (owner === "drop") {
		response.socket?.destroy();
	} else if (owner === "listed") {
		send(response, 200, listedAnalysisOf(repo));
	} else if (owner === "limited") {
		send(response, 200, limitedAnalysisOf(repo));
	} else if (owner === "cut") {
		// Cut by the quota and by a bound, with omitted links.
		const { summary } = listedAnalysisOf(repo);
		const omitted = { entrypoints: 1, dependencies: 1000, edges: 3 };
		send(
			response,
			200,
			listedAnalysisOf(repo, {
				truncated: true,
				truncationCauses: ["quota_exhausted", "node_limit"],
				quotaResetAt: "2026-12-05T15:30:20Z",
				summary: { ...summary, missing: 1006, omitted },
			}),
		);
	} else if (owner === "partial") {
		const summary = {
			workflows: 2,
			dependencies: 3,
			missing: 1,
			omitted: { entrypoints: 0, dependencies: 0, edges: 0 },
		};
		send(
			response,
			200,
			analysisOf(repo, { truncated: true, truncationCauses: ["timeout"], summary }),
		);
	} else {
		send(response, 200, analysisOf(repo));
	}
}

async function read(request: IncomingMessage) {
	let body = "";
	for await (const chunk of request) body += String(chunk);
	return body;
}

/** The first four characters of a snapshot identifier pick the scenario (`snapshotIdFor`). */
/** The repository a snapshot shows, of its own for each test. */
const snapshotRepo = (id: string) => `snapshot-${id.slice(4, 12)}/example-repo`;

/** Answers of the snapshots that are not a document: status, code and `Retry-After`. */
const snapshotProblems: Record<string, [status: number, code: Code, retryAfter?: number]> = {
	"0004": [404, "snapshot_not_found"],
	"0005": [503, "snapshot_unavailable", 3600],
	"0006": [429, "rate_limited", 360],
	"0007": [500, "internal_error"],
	"000b": [503, "snapshot_unavailable", 90_000],
	"000c": [503, "snapshot_unavailable"],
	"000d": [429, "rate_limited", 90_000],
	"000e": [429, "rate_limited"],
};

function snapshotDocument(id: string, scenario: string) {
	if (scenario === "0002") {
		// Cut by the quota: the time to resume must not be shown on a snapshot.
		const summary = {
			workflows: 1,
			dependencies: 1,
			missing: 2,
			omitted: { entrypoints: 0, dependencies: 0, edges: 0 },
		};
		const graph = analysisOf(snapshotRepo(id), {
			truncated: true,
			truncationCauses: ["quota_exhausted"],
			quotaResetAt: "2026-12-05T15:30:20Z",
			summary,
		});
		return snapshotOf(id, graph);
	}
	// A document with values and kinds that did not exist when the front was written.
	if (scenario === "0003") return snapshotOf(id, listedAnalysisOf(snapshotRepo(id)));
	return snapshotOf(id, analysisOf(snapshotRepo(id)));
}

function readSnapshot(id: string, response: ServerResponse) {
	const scenario = id.slice(0, 4);
	const problem = snapshotProblems[scenario];
	const failures = (calls.get(id) ?? []).length;
	if (problem || (scenario === "000a" && failures === 1)) {
		const [status, code, retryAfter] = problem ?? [503, "snapshot_unavailable", 10];
		const headers = retryAfter ? { "retry-after": String(retryAfter) } : {};
		const body: Omit<Problem, "code"> & { code: Code } = { title: API_TITLE, status, code };
		send(response, status, body, { "content-type": "application/problem+json", ...headers });
	} else if (scenario === "0008") {
		response.socket?.destroy();
	} else {
		send(response, 200, snapshotDocument(id, scenario), { "cache-control": "no-store" });
	}
}

/** Answers of the creation of a link that are not a link: status, code and `Retry-After`. */
const shareProblems: Record<string, [status: number, code: Code, retryAfter?: number]> = {
	"0003": [404, "analysis_expired"],
	"0004": [429, "rate_limited", 360],
	"0005": [429, "rate_limited", 90_000],
	"0006": [429, "rate_limited"],
	"0007": [503, "snapshot_storage_full"],
	"0008": [500, "internal_error"],
	"000d": [500, "brand_new_code"],
};

function createSnapshot(analysisId: string, response: ServerResponse) {
	const scenario = analysisId.slice(0, 4);
	const attempts = (calls.get(analysisId) ?? []).length;
	// A failure at the first attempt, then a link: "Try again" succeeds.
	const flaky: [number, Code] | undefined =
		scenario === "0009" && attempts === 1 ? [500, "internal_error"] : undefined;
	const problem = shareProblems[scenario] ?? flaky;
	if (problem) {
		const [status, code, retryAfter] = problem;
		const headers = retryAfter ? { "retry-after": String(retryAfter) } : {};
		const body: Omit<Problem, "code"> & { code: Code } = { title: API_TITLE, status, code };
		send(response, status, body, { "content-type": "application/problem+json", ...headers });
	} else if (scenario === "000c") {
		response.socket?.destroy();
	} else {
		const reference = {
			id: snapshotIdOf(analysisId),
			createdAt: "2026-12-10T14:00:00Z",
			expiresAt: "2027-03-10T14:00:00Z",
		};
		send(response, scenario === "0002" ? 200 : 201, reference);
	}
}

createServer(async (request, response) => {
	const url = new URL(request.url ?? "/", "http://fake");
	const wanted = url.searchParams.get("repo") ?? "";
	if (url.pathname === "/api/health") return send(response, 200, { status: "ok" });
	if (url.pathname === "/control/calls") return send(response, 200, calls.get(wanted) ?? []);
	if (url.pathname === "/control/release") {
		for (const release of held.get(wanted) ?? []) release();
		held.delete(wanted);
		return send(response, 200, {});
	}
	const snapshot = /^\/api\/snapshots\/([0-9a-f]{32})$/.exec(url.pathname);
	if (snapshot && request.method === "GET") {
		const id = snapshot[1]!;
		calls.set(id, [...(calls.get(id) ?? []), request.headers]);
		// Held until the test releases it: a snapshot being checked, without any fixed delay.
		if (id.startsWith("0009")) {
			held.set(id, [...(held.get(id) ?? []), () => readSnapshot(id, response)]);
			return;
		}
		return readSnapshot(id, response);
	}
	if (url.pathname === "/api/snapshots" && request.method === "POST") {
		const { analysisId } = JSON.parse(await read(request)) as { analysisId: string };
		calls.set(analysisId, [...(calls.get(analysisId) ?? []), request.headers]);
		// Held until the test releases it: a link being created, without any fixed delay.
		if (analysisId.startsWith("000a")) {
			held.set(analysisId, [
				...(held.get(analysisId) ?? []),
				() => createSnapshot(analysisId, response),
			]);
			return;
		}
		return createSnapshot(analysisId, response);
	}
	if (url.pathname !== "/api/analyses" || request.method !== "POST") return send(response, 404, {});

	const { repositoryUrl } = JSON.parse(await read(request)) as { repositoryUrl: string };
	const repo = repositoryUrl.replace("https://github.com/", "");
	calls.set(repo, [...(calls.get(repo) ?? []), request.headers]);
	// Held until the test releases it: a pending analysis without any fixed delay.
	if (repo.startsWith("held/")) {
		held.set(repo, [...(held.get(repo) ?? []), () => analyze(repo, response)]);
		return;
	}
	analyze(repo, response);
}).listen(FAKE_PORT, "127.0.0.1");
