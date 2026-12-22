import type { ReactNode } from "react";

import type { AnalysisNode } from "../analysis/contract.ts";
import type { AnalysisIndex, Link } from "../analysis/dependency-tree.ts";
import {
	githubUrl,
	label,
	location,
	type Mark,
	nodeOrigin,
	nodeState,
	nodeType,
} from "../analysis/node-facts.ts";
import { stateText } from "../graph/node-text.ts";
import { useI18n } from "../i18n/context.tsx";
import type { Messages } from "../i18n/en.ts";
import { NodeBadge } from "./node-badge.tsx";
import { LINK, Untranslated } from "./ui.tsx";

/** What the selection of a node announces. */
export const selectionAnnouncement = (t: Messages, node: AnalysisNode, repo: string) =>
	t.announceSelected(label(node, repo), stateText(t, node));

function stateSentence(t: Messages, node: AnalysisNode) {
	const state = nodeState(node);
	if (state.kind === "analyzed") return t.analyzedSentence;
	if (state.kind === "image") return t.imageSentence;
	return t.notAnalyzedSentence(t.causes[state.cause]);
}

/** A sentence about a limit, written and shown with the shape of its state. */
function Notice({ mark, children }: { mark: Mark; children: ReactNode }) {
	return (
		<p
			className={`flex items-start gap-1.5 font-semibold ${mark === "omitted" ? "text-limit" : "text-warning"}`}
		>
			<NodeBadge mark={mark} className="mt-0.5 size-3.5 shrink-0" />
			<span>{children}</span>
		</p>
	);
}

type RelationProps = {
	title: string;
	links: Link[];
	repo: string;
	/** Said instead of the list when it is empty. */
	empty: string;
};

function Relation({ title, links, repo, empty }: RelationProps) {
	const { t } = useI18n();
	return (
		<div>
			<dt className="font-semibold">{title}</dt>
			{links.length === 0 ? (
				<dd>{empty}</dd>
			) : (
				<dd>
					<ul>
						{links.map(({ node, assumed }) => (
							<li key={node.id}>
								{assumed ? (
									<Untranslated sentence={t.assumedLink} name={label(node, repo)} />
								) : (
									<span translate="no">{label(node, repo)}</span>
								)}
							</li>
						))}
					</ul>
				</dd>
			)}
		</div>
	);
}

type NodeDetailProps = {
	id: string;
	node: AnalysisNode;
	/** `owner/repo` of the analyzed repository. */
	repo: string;
	index: AnalysisIndex;
	/** `summary.omitted.edges` is not zero. */
	linksOmitted: boolean;
	/** Given from the graph only. */
	onShowInList?: () => void;
};

export function NodeDetail(props: NodeDetailProps) {
	const { id, node, repo, index, linksOmitted, onShowInList } = props;
	const { t } = useI18n();
	const where = location(node);
	const requested = node.version?.requested;
	const url = githubUrl(node.url);
	const origin = node.entrypoint ? undefined : nodeOrigin(node, repo);
	const state = nodeState(node);
	const omitted = state.kind === "analyzed" && state.omitted;
	// An empty list is only "none" when everything it could hold is known and shown.
	const noCallee =
		state.kind === "missing" ? t.unknownRelation : omitted ? t.noneShown : t.noRelation;
	return (
		<div
			id={id}
			role="group"
			// Focused by the program, from a search result when no graph is drawn.
			tabIndex={-1}
			aria-label={t.nodeDetailsOf(label(node, repo))}
			className="my-2 space-y-2 rounded-lg border border-input bg-card p-3 text-sm wrap-anywhere"
		>
			<p translate="no" className="text-base font-semibold">
				{node.name}
			</p>
			<p>
				{node.entrypoint ? t.entryPoint : t.types[nodeType(node, repo)]}
				{origin ? ` · ${t.origins[origin]}` : null}
			</p>
			{where ? <p translate="no">{where}</p> : null}
			{requested ? (
				<p>
					<Untranslated sentence={t.requestedVersion} name={requested} />
				</p>
			) : null}
			{state.kind === "missing" ? (
				<Notice mark="missing">{stateSentence(t, node)}</Notice>
			) : (
				<p>{stateSentence(t, node)}</p>
			)}
			{index.inCycle(node.id) ? <p>{t.partOfCycle}</p> : null}
			<dl className="space-y-2">
				<Relation
					title={t.calledBy}
					links={index.callers(node.id)}
					repo={repo}
					empty={t.noRelation}
				/>
				<Relation title={t.calls} links={index.callees(node.id)} repo={repo} empty={noCallee} />
			</dl>
			{omitted ? <Notice mark="omitted">{t.omittedSentence}</Notice> : null}
			{linksOmitted ? <Notice mark="omitted">{t.missingLinks}</Notice> : null}
			{url ? (
				<p>
					<a href={url} target="_blank" rel="noopener noreferrer" className={LINK}>
						{t.openOnGithub}
					</a>
				</p>
			) : null}
			{onShowInList ? (
				<p>
					<button type="button" onClick={onShowInList} className={LINK}>
						{t.showInList}
					</button>
				</p>
			) : null}
		</div>
	);
}
