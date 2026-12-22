/**
 * Types of the API come from `src/api/schemas.gen.ts`, generated from docs/api/openapi.yaml
 * (ADR 0010, ADR 0012): `pnpm api:types`. The runtime check is the generated `AnalysisResponse`.
 */
import type {
	AnalysisRequestOutput,
	AnalysisResponseOutput,
	EdgeOutput,
	NodeOutput,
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
