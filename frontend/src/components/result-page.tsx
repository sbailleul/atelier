import type { ReactNode, Ref } from "react";

import { type Analysis, isPartial } from "../analysis/contract.ts";
import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";
import type { Messages } from "../i18n/en.ts";
import { formatDate, formatTime } from "../i18n/format.ts";
import { DependencyList } from "./dependency-list.tsx";
import { PartialWarning } from "./partial-warning.tsx";
import { Heading, Screen, Untranslated } from "./ui.tsx";

// The numbers come from `summary`: nothing is counted here.
function workflowCount(t: Messages, { summary: { workflows, omitted } }: Analysis) {
	return omitted.entrypoints > 0
		? t.workflowsShown(workflows, workflows + omitted.entrypoints)
		: t.workflows(workflows);
}

function dependencyCount(t: Messages, { summary, truncated }: Analysis) {
	const { dependencies, omitted } = summary;
	return truncated || omitted.dependencies > 0
		? t.dependenciesAtLeast(dependencies + omitted.dependencies)
		: t.dependencies(dependencies);
}

/** Empty when nothing is missing. */
const missingCount = (t: Messages, { summary: { missing } }: Analysis) =>
	missing > 0 ? [t.notAnalyzed(missing)] : [];

/** What the end of an analysis announces: the dependencies are left to the page. */
export const announcedCounts = (t: Messages, analysis: Analysis) => [
	workflowCount(t, analysis),
	...missingCount(t, analysis),
];

const headerCounts = (t: Messages, analysis: Analysis) => [
	workflowCount(t, analysis),
	dependencyCount(t, analysis),
	...missingCount(t, analysis),
];

type ResultPageProps = {
	analysis: Analysis;
	homeLink: ReactNode;
	headingRef?: Ref<HTMLHeadingElement>;
};

/**
 * A result: header, warning and list. The graph and the tabs that switch to it come with the next
 * pull request of #9. Holds a date: only rendered in the browser.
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
				<p className="text-base text-foreground">{headerCounts(t, analysis).join(" · ")}</p>
				<p>{t.analyzedOn(formatDate(locale, generatedAt), formatTime(locale, generatedAt))}</p>
			</div>
			<p>{homeLink}</p>
			{partial ? <PartialWarning analysis={analysis} /> : null}
			<DependencyList analysis={analysis} />
		</Screen>
	);
}
