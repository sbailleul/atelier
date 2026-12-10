/**
 * Search and filters, above the tabs: one set of results for the graph and the list. Choosing one
 * shows the node in the view on screen.
 */
import { useDeferredValue, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { Analysis, AnalysisNode } from "../analysis/contract.ts";
import { label } from "../analysis/node-facts.ts";
import {
	type Criteria,
	isSearching,
	NO_CRITERIA,
	searchNodes,
	searchType,
	type SearchType,
	searchTypes,
} from "../analysis/search.ts";
import type { Selection, Store } from "../analysis/store.ts";
import { useI18n } from "../i18n/context.tsx";
import type { Messages } from "../i18n/en.ts";
import { NodeStatus } from "./node-status.tsx";
import { LINK } from "./ui.tsx";

const FIELD = "min-h-12 rounded-md border border-input bg-card px-3";

const typeName = (t: Messages, type: SearchType) =>
	type === "entryPoint" ? t.entryPoint : t.types[type];

function Result(props: {
	node: AnalysisNode;
	repo: string;
	selection: Store<Selection>;
	onPick: (node: AnalysisNode) => void;
}) {
	const { node, repo, selection, onPick } = props;
	const { t } = useI18n();
	// Each result only follows its own state.
	const current = useSyncExternalStore(
		selection.subscribe,
		() => selection.get()?.id === node.id,
		() => false,
	);
	return (
		<li className="border-b border-border last:border-b-0">
			<button
				type="button"
				aria-current={current ? "true" : undefined}
				onClick={() => onPick(node)}
				// Inside: the scrolling box would clip an outline around the button.
				className="group block min-h-12 w-full px-3 py-2 text-left wrap-anywhere -outline-offset-2 hover:bg-muted aria-current:bg-muted"
			>
				<span
					translate="no"
					className="block font-medium group-aria-current:font-bold group-aria-current:underline"
				>
					{label(node, repo)}
				</span>
				<span className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
					<span>{typeName(t, searchType(node, repo))}</span>
					{/* Two workflows may have the same name. */}
					{node.entrypoint && node.path ? <span translate="no">{node.path}</span> : null}
					<NodeStatus node={node} />
				</span>
			</button>
		</li>
	);
}

type NodeSearchProps = {
	analysis: Analysis;
	/** Shared with the graph and the list. */
	selection: Store<Selection>;
	onPick: (node: AnalysisNode) => void;
};

export function NodeSearch({ analysis, selection, onPick }: NodeSearchProps) {
	const { t } = useI18n();
	const id = useId();
	const input = useRef<HTMLInputElement>(null);
	const [criteria, setCriteria] = useState<Criteria>(NO_CRITERIA);
	// Typing comes before listing up to 300 results.
	const applied = useDeferredValue(criteria);
	const { nodes } = analysis;
	const repo = analysis.source.name;
	const types = useMemo(() => searchTypes(nodes, repo), [nodes, repo]);
	const searching = isSearching(applied);
	const found = useMemo(
		() => (isSearching(applied) ? searchNodes(nodes, repo, applied) : []),
		[nodes, repo, applied],
	);
	const change = (next: Partial<Criteria>) => setCriteria((previous) => ({ ...previous, ...next }));

	return (
		<search className="block space-y-3">
			<div className="space-y-2">
				<label htmlFor={id} className="block font-semibold">
					{t.searchLabel}
				</label>
				<p id={`${id}-help`} className="text-sm text-muted-foreground">
					{t.searchHelp}
				</p>
				<input
					ref={input}
					id={id}
					type="search"
					value={criteria.text}
					onChange={(event) => change({ text: event.target.value })}
					autoComplete="off"
					spellCheck={false}
					aria-describedby={`${id}-help`}
					className={`${FIELD} w-full`}
				/>
			</div>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				<label className="flex max-w-full flex-wrap items-center gap-2">
					{t.typeFilter}
					<select
						value={criteria.type}
						onChange={(event) => change({ type: event.target.value as Criteria["type"] })}
						className={`${FIELD} max-w-full`}
					>
						<option value="">{t.allTypes}</option>
						{types.map((type) => (
							<option key={type} value={type}>
								{typeName(t, type)}
							</option>
						))}
					</select>
				</label>
				<label className="flex min-h-12 items-center gap-2">
					<input
						type="checkbox"
						checked={criteria.limitedOnly}
						onChange={(event) => change({ limitedOnly: event.target.checked })}
						className="size-6 shrink-0 accent-primary"
					/>
					{t.limitedOnly}
				</label>
				{isSearching(criteria) ? (
					<button
						type="button"
						onClick={() => {
							setCriteria(NO_CRITERIA);
							// The button is about to be removed.
							input.current?.focus();
						}}
						className={LINK}
					>
						{t.clearSearch}
					</button>
				) : null}
			</div>
			{/* Present from the start, so that screen readers pick up the count. */}
			<p role="status" data-search-count className={searching ? "font-semibold" : "sr-only"}>
				{searching ? (found.length ? t.searchCount(found.length) : t.noSearchResult) : null}
			</p>
			{found.length > 0 ? (
				<ul
					aria-label={t.searchResults}
					className="max-h-64 overflow-y-auto rounded-lg border border-input"
				>
					{found.map((node) => (
						<Result key={node.id} node={node} repo={repo} selection={selection} onPick={onPick} />
					))}
				</ul>
			) : null}
		</search>
	);
}
