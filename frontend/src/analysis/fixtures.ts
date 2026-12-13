/** Made up answers of the back, for the unit and end-to-end tests. */
import type { Graph } from "../graph/model.ts";
import type { Analysis, AnalysisEdge, AnalysisNode } from "./contract.ts";
import type { Snapshot } from "./snapshot.ts";

/** Where a link is declared, in the made up files. */
const occurrence = { location: "jobs.build.steps[0]" };

export function analysisOf(name: string, overrides: Partial<Analysis> = {}): Analysis {
	return {
		schemaVersion: 1,
		source: {
			provider: "github",
			name,
			branch: "main",
			revision: "0123456789abcdef0123456789abcdef01234567",
			url: `https://github.com/${name}`,
		},
		generatedAt: "2026-12-05T14:05:00Z",
		truncated: false,
		truncationCauses: [],
		summary: {
			workflows: 1,
			dependencies: 1,
			missing: 0,
			omitted: { entrypoints: 0, dependencies: 0, edges: 0 },
		},
		nodes: [
			{ id: "a", kind: "workflow", name: "ci.yml", entrypoint: true, status: "analyzed" },
			{
				id: "b",
				kind: "action",
				name: "actions/checkout",
				version: { requested: "v5" },
				entrypoint: false,
				status: "analyzed",
			},
		],
		edges: [
			{ id: "e", from: "a", to: "b", kind: "uses", assumed: false, occurrences: [occurrence] },
		],
		issues: [],
		...overrides,
	};
}

const blob = (namespace: string, path: string) =>
	`https://github.com/${namespace}/blob/0123456/${path}`;

const node = (id: string, values: Partial<AnalysisNode>): AnalysisNode => ({
	id,
	kind: "action",
	name: id,
	entrypoint: false,
	status: "analyzed",
	...values,
});

const edge = (from: string, to: string, values: Partial<AnalysisEdge> = {}): AnalysisEdge => ({
	id: `${from}-${to}`,
	from,
	to,
	kind: "uses",
	assumed: false,
	occurrences: [occurrence],
	...values,
});

/**
 * A result with what the list has to show: nested and shared dependencies, a local action, a
 * cycle, an image, each kind of failure and a dependency of a kind to come. Nothing in it is real.
 */
export function listedAnalysisOf(name: string, overrides: Partial<Analysis> = {}): Analysis {
	const external = (id: string, path: string, values: Partial<AnalysisNode> = {}) =>
		node(id, {
			namespace: "example-org/shared",
			path,
			version: { requested: "v1" },
			url: `https://github.com/example-org/shared/tree/v1/${path}`,
			...values,
		});
	const entry = (id: string, file: string, title: string) =>
		node(id, {
			kind: "workflow",
			name: title,
			namespace: name,
			path: `.github/workflows/${file}`,
			url: blob(name, `.github/workflows/${file}`),
			entrypoint: true,
		});
	const nodes: AnalysisNode[] = [
		entry("ci", "ci.yml", "Continuous integration"),
		entry("release", "release.yml", "Release"),
		node("setup", {
			name: "Set up the tools",
			namespace: name,
			path: ".github/actions/setup",
			url: `https://github.com/${name}/tree/0123456/.github/actions/setup`,
		}),
		external("build", ".github/workflows/build.yml", { kind: "workflow", name: "Shared build" }),
		external("cache", "cache"),
		node("image", {
			kind: "container-image",
			name: "docker://alpine:3",
			status: "not_analyzed",
			reason: "not_followed",
		}),
		external("gone", "gone", {
			status: "failed",
			reason: "repository_not_found",
			url: "javascript:alert(1)",
		}),
		external("broken", "broken", { status: "failed", reason: "parse_error" }),
		node("odd", {
			kind: "unknown",
			name: "${{ matrix.action }}",
			status: "failed",
			reason: "invalid_reference",
		}),
		external("deep", "deep", { status: "not_analyzed", reason: "depth_limit" }),
		external("next", "next", { kind: "future-kind", status: "not_analyzed", reason: "novel" }),
	];
	return analysisOf(name, {
		summary: {
			workflows: 2,
			dependencies: 9,
			missing: 5,
			omitted: { entrypoints: 0, dependencies: 0, edges: 0 },
		},
		nodes,
		edges: [
			edge("ci", "setup", { assumed: true }),
			edge("ci", "build", { kind: "calls" }),
			edge("release", "setup", { assumed: true }),
			edge("setup", "cache"),
			edge("setup", "image"),
			// `cache` calls `setup` back: a cycle.
			edge("cache", "setup"),
			edge("build", "cache"),
			edge("build", "gone"),
			edge("build", "broken"),
			edge("build", "odd"),
			edge("build", "deep"),
			edge("build", "next"),
		],
		...overrides,
	});
}

/**
 * One node for each situation of a limitation: every cause, an entry point that could not be read,
 * omitted dependencies (with some and none shown) and an image. Nothing in it is real.
 */
export function limitedAnalysisOf(name: string, overrides: Partial<Analysis> = {}): Analysis {
	const dependency = (id: string, values: Partial<AnalysisNode> = {}) =>
		node(id, {
			namespace: "example-org/shared",
			path: id,
			version: { requested: "v1" },
			...values,
		});
	const failed = (id: string, reason: string) => dependency(id, { status: "failed", reason });
	const stopped = (id: string, reason: string) =>
		dependency(id, { status: "not_analyzed", reason });
	const entry = (id: string, values: Partial<AnalysisNode>) =>
		node(id, {
			kind: "workflow",
			namespace: name,
			path: `.github/workflows/${id}.yml`,
			entrypoint: true,
			...values,
		});
	const dependencies: AnalysisNode[] = [
		failed("private", "repository_not_found"),
		failed("version", "ref_not_found"),
		failed("file", "file_not_found"),
		failed("denied", "access_denied"),
		failed("binary", "unreadable"),
		failed("yaml", "parse_error"),
		failed("large", "file_too_large"),
		failed("reference", "invalid_reference"),
		stopped("quota", "quota_exhausted"),
		stopped("depth", "depth_limit"),
		stopped("requests", "request_limit"),
		stopped("time", "timeout"),
		stopped("novel", "brand_new_reason"),
		dependency("partial", { omittedEdges: 4 }),
		node("image", {
			kind: "container-image",
			name: "docker://alpine:3",
			status: "not_analyzed",
			reason: "not_followed",
		}),
	];
	return analysisOf(name, {
		truncated: true,
		truncationCauses: [
			"quota_exhausted",
			"depth_limit",
			"request_limit",
			"timeout",
			"node_limit",
			"edge_limit",
			"brand_new_limit",
		],
		quotaResetAt: "2026-12-05T15:30:20Z",
		summary: {
			workflows: 2,
			dependencies: dependencies.length,
			missing: 17,
			omitted: { entrypoints: 1, dependencies: 2, edges: 3 },
		},
		nodes: [
			entry("ci", { name: "Continuous integration", omittedEdges: 2 }),
			entry("nightly", { name: "Nightly", status: "failed", reason: "parse_error" }),
			...dependencies,
		],
		edges: dependencies.map(({ id }) => edge("ci", id)),
		issues: [
			{ code: "parse_error", nodeId: "yaml" },
			{ code: "brand_new_issue", nodeId: "novel" },
			{ code: "node_limit" },
		],
		...overrides,
	});
}

/** A snapshot of `graph`, as `GET /api/snapshots/{id}` returns it. */
export function snapshotOf(
	id: string,
	graph: Analysis,
	overrides: Partial<Snapshot> = {},
): Snapshot {
	return {
		id,
		createdAt: "2026-12-10T14:00:00Z",
		expiresAt: "2027-03-10T14:00:00Z",
		graph,
		...overrides,
	};
}

/** The result for a synthetic graph, for the tests and measurements of the graph. */
export function graphAnalysisOf(name: string, { nodes, edges }: Graph): Analysis {
	const workflows = nodes.filter((each) => each.entrypoint).length;
	return analysisOf(name, {
		summary: {
			workflows,
			dependencies: nodes.length - workflows,
			missing: 0,
			omitted: { entrypoints: 0, dependencies: 0, edges: 0 },
		},
		nodes: [...nodes],
		edges: edges.map((each) => ({ ...each, assumed: false, occurrences: [occurrence] })),
	});
}
