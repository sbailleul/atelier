/**
 * Types of the API come from `src/api/schemas.gen.ts`, generated from docs/api/openapi.yaml
 * (ADR 0010, ADR 0012): `pnpm api:types`. The runtime check below stays written by hand.
 */
import type {
	AnalysisRequestOutput,
	AnalysisResponseOutput,
	EdgeOutput,
	IssueOutput,
	NodeOutput,
	SourceOutput,
	SummaryOutput,
	VersionOutput,
} from "../api/schemas.gen.ts";

export type AnalysisRequest = AnalysisRequestOutput;
/** Response of `POST /api/analyses`, as relayed to the browser. */
export type Analysis = AnalysisResponseOutput;
export type AnalysisNode = NodeOutput;
export type AnalysisEdge = EdgeOutput;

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
/**
 * A shape names every key of its generated type, optional ones included: a field added to the
 * contract does not compile until it is checked here. Other keys of a response are ignored, and
 * open lists (`kind`, `reason`, causes, issue codes) accept any string.
 */
const object =
	<T>(shape: Record<keyof T, Check>): Check =>
	(value) =>
		typeof value === "object" &&
		value !== null &&
		Object.entries<Check>(shape).every(([key, check]) =>
			check((value as Record<string, unknown>)[key]),
		);

const source = object<SourceOutput>({
	provider: isString,
	name: isString,
	branch: isString,
	revision: isString,
	url: isString,
});

const version = object<VersionOutput>({
	requested: optional(isString),
	resolved: optional(isString),
});

const node = object<AnalysisNode>({
	id: isString,
	kind: isString,
	name: isString,
	namespace: optional(isString),
	path: optional(isString),
	url: optional(isString),
	version: optional(version),
	entrypoint: isBoolean,
	status: (value) => value === "analyzed" || value === "not_analyzed" || value === "failed",
	reason: optional(isString),
	omittedEdges: optional(isCount),
});

const occurrence = object<AnalysisEdge["occurrences"][number]>({ location: isString });

const edge = object<AnalysisEdge>({
	id: isString,
	from: isString,
	to: isString,
	kind: isString,
	assumed: isBoolean,
	occurrences: arrayOf(occurrence),
});

const summary = object<SummaryOutput>({
	workflows: isCount,
	dependencies: isCount,
	missing: isCount,
	omitted: object<SummaryOutput["omitted"]>({
		entrypoints: isCount,
		dependencies: isCount,
		edges: isCount,
	}),
});

const issue = object<IssueOutput>({ code: isString, nodeId: optional(isString) });

const analysis = object<Analysis>({
	analysisId: optional(isString),
	schemaVersion: (value) => value === 1,
	source,
	generatedAt: isDate,
	truncated: isBoolean,
	truncationCauses: arrayOf(isString),
	quotaResetAt: optional(isDate),
	summary,
	nodes: arrayOf(node),
	edges: arrayOf(edge),
	issues: arrayOf(issue),
});

export const isAnalysis = (value: unknown): value is Analysis => analysis(value);
