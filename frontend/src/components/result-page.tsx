import type { ReactNode, Ref } from "react";

import { type Analysis, isPartial } from "../analysis/contract.ts";
import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";
import type { Messages } from "../i18n/en.ts";
import { formatDate, formatTime } from "../i18n/format.ts";
import { Alert, Heading, Screen, Untranslated } from "./ui.tsx";

/** The counters of the header. The numbers come from `summary`: nothing is counted here. */
export function resultCounts(t: Messages, { summary, truncated }: Analysis): string[] {
	const { workflows, dependencies, missing, omitted } = summary;
	const counts = [
		omitted.entrypoints > 0
			? t.workflowsShown(workflows, workflows + omitted.entrypoints)
			: t.workflows(workflows),
		truncated || omitted.dependencies > 0
			? t.dependenciesAtLeast(dependencies + omitted.dependencies)
			: t.dependencies(dependencies),
	];
	if (missing > 0) counts.push(t.notAnalyzed(missing));
	return counts;
}

type ResultPageProps = {
	analysis: Analysis;
	homeLink: ReactNode;
	headingRef?: Ref<HTMLHeadingElement>;
};

/**
 * Header of a result. The graph, the list and the sentences of the partial result warning come
 * with the next pull requests of #9. Holds a date: only rendered in the browser.
 */
export function ResultPage({ analysis, homeLink, headingRef }: ResultPageProps) {
	const { locale, t } = useI18n();
	const { name, branch, revision } = analysis.source;
	const generatedAt = new Date(analysis.generatedAt);
	const partial = isPartial(analysis);
	return (
		<Screen>
			<title>{documentTitle(partial ? t.partialDocumentTitle(name) : name)}</title>
			<Heading ref={headingRef}>
				<span translate="no">{name}</span>
			</Heading>
			<div className="space-y-1 text-sm text-muted-foreground wrap-anywhere">
				<p>
					<Untranslated
						sentence={(value) => t.resultSource(value, revision.slice(0, 7))}
						name={branch}
					/>
				</p>
				<p className="text-base text-foreground">{resultCounts(t, analysis).join(" · ")}</p>
				<p>{t.analyzedOn(formatDate(locale, generatedAt), formatTime(locale, generatedAt))}</p>
			</div>
			{partial ? <Alert tone="warning" title={t.partialTitle} /> : null}
			<p>{homeLink}</p>
		</Screen>
	);
}
