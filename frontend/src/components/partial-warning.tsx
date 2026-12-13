import type { Analysis } from "../analysis/contract.ts";
import { type Cause, FAILURE_CAUSES, nodeState, STOP_CAUSES } from "../analysis/node-facts.ts";
import { useI18n } from "../i18n/context.tsx";
import type { Messages } from "../i18n/en.ts";
import { formatResumeTime } from "../i18n/format.ts";
import type { Locale } from "../i18n/locale.ts";
import { Alert } from "./ui.tsx";

/** `summary.omitted.dependencies` stops there: it means "that many or more". */
const OMITTED_CAP = 1000;

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * One line per limitation present, in the order of the hand-off. Bounds come from
 * `truncationCauses`, causes and their counts from `nodes`: never from `issues`, which is capped.
 */
function limitationLines(t: Messages, { truncationCauses, summary, nodes }: Analysis): string[] {
	const counts = new Map<Cause, number>();
	let marked = 0;
	for (const node of nodes) {
		const state = nodeState(node);
		if (state.kind === "missing") counts.set(state.cause, (counts.get(state.cause) ?? 0) + 1);
		else if (state.kind === "analyzed" && state.omitted) marked += 1;
	}
	const lines: string[] = [];
	const add = (text: string, count = 0) =>
		lines.push(count > 0 ? t.limitationNodes(text, t.nodeCount(count)) : text);
	const addCause = (cause: Cause) => add(capitalized(t.causes[cause]), counts.get(cause));

	for (const stop of STOP_CAUSES) {
		if (truncationCauses.includes(stop) || counts.has(stop)) addCause(stop);
	}
	const bounds: [value: string, text: string][] = [
		["node_limit", t.nodeLimit],
		["edge_limit", t.edgeLimit],
		["entrypoint_limit", t.entrypointLimit],
	];
	for (const [value, text] of bounds) {
		if (truncationCauses.includes(value)) add(text);
	}
	const known = new Set<string>([...STOP_CAUSES, ...bounds.map(([value]) => value)]);
	if (truncationCauses.some((value) => !known.has(value))) add(t.otherLimit);
	for (const cause of [...FAILURE_CAUSES, "unknown" as const]) {
		if (counts.has(cause)) addCause(cause);
	}
	if (marked > 0) add(t.statuses.omitted, marked);

	const { entrypoints, dependencies } = summary.omitted;
	const leftOut = entrypoints + dependencies;
	if (leftOut > 0) {
		add((dependencies >= OMITTED_CAP ? t.leftOutAtLeast : t.leftOut)(leftOut));
	}
	return lines;
}

/** What the warning says, in the order it is read. */
export function partialContent(
	t: Messages,
	locale: Locale,
	analysis: Analysis,
	/** False on a snapshot: nobody can start a new analysis from it at a given time. */
	resume = true,
) {
	const { truncated, truncationCauses, quotaResetAt, generatedAt, summary } = analysis;
	const { missing } = summary;
	let count: string | undefined;
	if (missing > 0) {
		count = truncated ? t.notAnalyzedAndMore(missing) : t.couldNotAnalyze(missing);
	} else if (truncated) {
		count = t.referencesMayBeMissing;
	}
	let retry: string | undefined;
	if (resume && truncationCauses.includes("quota_exhausted") && quotaResetAt !== undefined) {
		const time = formatResumeTime(locale, Date.parse(generatedAt), Date.parse(quotaResetAt));
		retry = t.newAnalysisAfter(time);
	}
	return { count, lines: limitationLines(t, analysis), retry };
}

/** Holds a time: only rendered in the browser. */
export function PartialWarning({ analysis, resume }: { analysis: Analysis; resume?: boolean }) {
	const { locale, t } = useI18n();
	const { count, lines, retry } = partialContent(t, locale, analysis, resume);
	return (
		<Alert tone="warning" title={t.partialTitle}>
			{count ? <p>{count}</p> : null}
			{lines.length > 0 ? (
				<ul className="list-disc pl-5">
					{lines.map((line) => (
						<li key={line}>{line}</li>
					))}
				</ul>
			) : null}
			{retry ? <p>{retry}</p> : null}
		</Alert>
	);
}
