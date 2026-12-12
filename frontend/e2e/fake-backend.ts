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
} from "../src/analysis/fixtures.ts";
import { denseGraph, layeredGraph, smallGraph } from "../src/graph/synthetic-graph.ts";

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
	if (graph) {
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
