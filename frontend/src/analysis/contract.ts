/** Response of `POST /api/analyses` (docs/api/openapi.yaml), as relayed to the browser. */
import type { GraphEdge, GraphNode } from "../graph/model.ts";

export type AnalysisNode = GraphNode & {
	namespace?: string;
	path?: string;
	url?: string;
	version?: { requested?: string; resolved?: string };
	/** Outgoing links left out by a bound, on an analyzed node only. */
	omittedEdges?: number;
};

export type AnalysisEdge = GraphEdge & { assumed: boolean };

export type Analysis = {
	schemaVersion: 1;
	source: { name: string; branch: string; revision: string; url: string };
	generatedAt: string;
	truncated: boolean;
	truncationCauses: string[];
	quotaResetAt?: string;
	summary: {
		workflows: number;
		dependencies: number;
		missing: number;
		omitted: { entrypoints: number; dependencies: number; edges: number };
	};
	nodes: AnalysisNode[];
	edges: AnalysisEdge[];
};

/** `status` and `code` are both absent when the back did not answer (ADR 0005). */
export type AnalysisFailure = { status?: number; code?: string; retryAfter?: number };

export type AnalysisResult =
	| { ok: true; analysis: Analysis }
	| { ok: false; failure: AnalysisFailure };

export const isPartial = ({ truncated, summary }: Analysis) => truncated || summary.missing > 0;

type Check = (value: unknown) => boolean;

const isString: Check = (value) => typeof value === "string";
const isBoolean: Check = (value) => typeof value === "boolean";
const isCount: Check = (value) => Number.isSafeInteger(value) && (value as number) >= 0;
const isDate: Check = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
const optional =
	(check: Check): Check =>
	(value) =>
		value === undefined || check(value);
const arrayOf =
	(check: Check): Check =>
	(value) =>
		Array.isArray(value) && value.every(check);
const object =
	(shape: Record<string, Check>): Check =>
	(value) =>
		typeof value === "object" &&
		value !== null &&
		Object.entries(shape).every(([key, check]) => check((value as Record<string, unknown>)[key]));

const node = object({
	id: isString,
	kind: isString,
	name: isString,
	namespace: optional(isString),
	path: optional(isString),
	url: optional(isString),
	version: optional(object({ requested: optional(isString), resolved: optional(isString) })),
	entrypoint: isBoolean,
	status: (value) => value === "analyzed" || value === "not_analyzed" || value === "failed",
	reason: optional(isString),
	omittedEdges: optional(isCount),
});

const edge = object({
	id: isString,
	from: isString,
	to: isString,
	kind: isString,
	assumed: isBoolean,
});

const analysis = object({
	schemaVersion: (value) => value === 1,
	source: object({ name: isString, branch: isString, revision: isString, url: isString }),
	generatedAt: isDate,
	truncated: isBoolean,
	truncationCauses: arrayOf(isString),
	quotaResetAt: optional(isDate),
	summary: object({
		workflows: isCount,
		dependencies: isCount,
		missing: isCount,
		omitted: object({ entrypoints: isCount, dependencies: isCount, edges: isCount }),
	}),
	nodes: arrayOf(node),
	edges: arrayOf(edge),
});

export const isAnalysis = (value: unknown): value is Analysis => analysis(value);
