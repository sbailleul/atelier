import { type ReactNode, type Ref, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { type Analysis, type AnalysisNode, isPartial } from "../analysis/contract.ts";
import { indexAnalysis } from "../analysis/dependency-tree.ts";
import type { CreateLink } from "../analysis/share.ts";
import { createStore, type Selection } from "../analysis/store.ts";
import type { View } from "../analysis/visit-store.ts";
import { type GraphActions, GraphPanel, type GraphStatus } from "../graph/graph-panel.tsx";
import { useAnnounce } from "../i18n/announcer.tsx";
import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";
import type { Messages } from "../i18n/en.ts";
import { formatDate, formatTime } from "../i18n/format.ts";
import { DependencyList, type ListActions } from "./dependency-list.tsx";
import { selectionAnnouncement } from "./node-detail.tsx";
import { NodeSearch } from "./node-search.tsx";
import { PartialWarning } from "./partial-warning.tsx";
import { ShareSection } from "./share-link.tsx";
import { Alert, CONTAINER, Heading, Untranslated, WIDE_CONTAINER } from "./ui.tsx";
import { panelId, tabId, ViewTabs } from "./view-tabs.tsx";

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

/** The graph and the list of one result, with what they share: search, tab and selected node. */
function Views({
	analysis,
	initialView,
	onViewChange,
}: {
	analysis: Analysis;
	initialView: View;
	onViewChange?: (view: View) => void;
}) {
	const { t } = useI18n();
	const announce = useAnnounce();
	const [view, setView] = useState(initialView);
	// The engine and the library are only loaded once the graph is shown.
	const [graphShown, setGraphShown] = useState(initialView === "graph");
	/** The layout ended while the list was on screen, and the graph has not been opened since. */
	const [readyUnseen, setReadyUnseen] = useState(false);
	const [graphStatus, setGraphStatus] = useState<GraphStatus>();
	const [selection] = useState(() => createStore<Selection>(null));
	const index = useMemo(() => indexAnalysis(analysis), [analysis]);
	const list = useRef<ListActions>(null);
	const graph = useRef<GraphActions>(null);
	/** The drawn graph has been on screen. */
	const seen = useRef(false);

	function show(next: View) {
		setView(next);
		onViewChange?.(next);
		if (next === "graph") {
			if (readyUnseen) seen.current = true;
			setGraphShown(true);
			setReadyUnseen(false);
		}
	}

	/** A search result: shown where the visitor is, without changing the tab. */
	function pick(node: AnalysisNode) {
		announce(selectionAnnouncement(t, node, analysis.source.name));
		if (view === "list") list.current?.show(node.id);
		else {
			// Rendered first: without a drawing, it is the detail that takes the focus.
			flushSync(() => selection.set({ id: node.id }));
			graph.current?.show(node.id);
		}
	}

	return (
		<>
			<div className={`${CONTAINER} space-y-4`}>
				<NodeSearch analysis={analysis} selection={selection} onPick={pick} />
				<ViewTabs
					view={view}
					onChange={show}
					labels={{ graph: readyUnseen ? t.tabGraphReady : t.tabGraph, list: t.tabList }}
				/>
			</div>
			<div
				id={panelId("graph")}
				role="tabpanel"
				aria-labelledby={tabId("graph")}
				hidden={view !== "graph"}
				className={WIDE_CONTAINER}
			>
				{graphShown ? (
					<GraphPanel
						ref={graph}
						analysis={analysis}
						index={index}
						selection={selection}
						label={t.graphName(
							analysis.source.name,
							workflowCount(t, analysis),
							dependencyCount(t, analysis),
						)}
						active={view === "graph"}
						onStatus={setGraphStatus}
						onReady={() => {
							if (view === "graph") seen.current = true;
							else if (!seen.current) setReadyUnseen(true);
						}}
						onShowList={() => {
							// The link is about to be hidden: its focus goes to the tab it opens.
							flushSync(() => show("list"));
							document.getElementById(tabId("list"))?.focus();
						}}
						onShowInList={(id) => {
							flushSync(() => show("list"));
							list.current?.show(id);
						}}
					/>
				) : null}
			</div>
			<div
				id={panelId("list")}
				role="tabpanel"
				aria-labelledby={tabId("list")}
				hidden={view !== "list"}
				className={CONTAINER}
			>
				<DependencyList ref={list} analysis={analysis} selection={selection} />
			</div>
			{/* Outside the panels: also heard from the list. */}
			<p role="status" data-graph-status className="sr-only">
				{graphStatus ? t[graphStatus] : null}
			</p>
		</>
	);
}

/** What turns a result into a snapshot (ADR 0009): the frozen banner, an action and a contact. */
export type SnapshotParts = {
	/** `expiresAt` of the snapshot. */
	expiresAt: string;
	/** Under the banner: a new analysis of the repository. */
	analyzeNow: ReactNode;
	/** End of the page; absent when no contact is configured. */
	removal?: ReactNode;
};

type ResultPageProps = {
	analysis: Analysis;
	snapshot?: SnapshotParts;
	/**
	 * How to share this result. Only used when the document carries an `analysisId`, and never on a
	 * snapshot: its address is the link.
	 */
	share?: { create: CreateLink; onRerun: () => void };
	homeLink: ReactNode;
	headingRef?: Ref<HTMLHeadingElement>;
	/** The view picked earlier in the visit. */
	initialView?: View;
	onViewChange?: (view: View) => void;
};

function pageTitle(t: Messages, name: string, partial: boolean, snapshot: boolean) {
	if (snapshot)
		return partial ? t.snapshotPartialDocumentTitle(name) : t.snapshotDocumentTitle(name);
	return partial ? t.partialDocumentTitle(name) : name;
}

/** A result: header, warning, graph and list. Holds a date: only rendered in the browser. */
export function ResultPage(props: ResultPageProps) {
	const { analysis, snapshot, share, homeLink, headingRef } = props;
	const { initialView = "graph", onViewChange } = props;
	const { locale, t } = useI18n();
	const { name, branch, revision } = analysis.source;
	const generatedAt = new Date(analysis.generatedAt);
	const partial = isPartial(analysis);
	return (
		<main className="space-y-6 py-8">
			<title>{documentTitle(pageTitle(t, name, partial, snapshot !== undefined))}</title>
			<div className={`${CONTAINER} space-y-6`}>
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
					{snapshot ? null : (
						<p>{t.analyzedOn(formatDate(locale, generatedAt), formatTime(locale, generatedAt))}</p>
					)}
				</div>
				{snapshot ? (
					<>
						<Alert tone="information" title={t.snapshotTitle}>
							<p>
								{t.snapshotMessage(
									formatDate(locale, generatedAt),
									formatTime(locale, generatedAt),
									formatDate(locale, new Date(snapshot.expiresAt)),
								)}
							</p>
						</Alert>
						<p>{snapshot.analyzeNow}</p>
					</>
				) : null}
				<ShareSection
					homeLink={homeLink}
					share={
						share && analysis.analysisId && !snapshot
							? { ...share, analysisId: analysis.analysisId, partial }
							: undefined
					}
				/>
				{partial ? <PartialWarning analysis={analysis} resume={!snapshot} /> : null}
			</div>
			<Views analysis={analysis} initialView={initialView} onViewChange={onViewChange} />
			{snapshot?.removal ? <div className={CONTAINER}>{snapshot.removal}</div> : null}
		</main>
	);
}
