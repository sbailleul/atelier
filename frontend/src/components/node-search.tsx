/**
 * Search and filters, above the tabs: one set of results for the graph and the list. Choosing one
 * shows the node in the view on screen. Folded under 64rem (docs/design/9-recherche.md).
 */
import { type KeyboardEvent, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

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
import { Chevron, LINK } from "./ui.tsx";

const FIELD = "min-h-12 rounded-md border border-input bg-card px-3";

const typeName = (t: Messages, type: SearchType) =>
	type === "entryPoint" ? t.entryPoint : t.types[type];

type ResultProps = {
	node: AnalysisNode;
	repo: string;
	/** It is the selected node. */
	current: boolean;
	/** It holds the only tab stop of the results. */
	tabbable: boolean;
	onChoose: () => void;
	onFocus: () => void;
	onKeyDown: (event: KeyboardEvent) => void;
};

function Result({ node, repo, current, tabbable, onChoose, onFocus, onKeyDown }: ResultProps) {
	const { t } = useI18n();
	return (
		<li className="border-b border-border last:border-b-0">
			<button
				type="button"
				tabIndex={tabbable ? 0 : -1}
				aria-current={current ? "true" : undefined}
				onClick={onChoose}
				onFocus={onFocus}
				onKeyDown={onKeyDown}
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
	/** Moves the focus to where the node is shown. */
	onPick: (node: AnalysisNode) => void;
};

export function NodeSearch({ analysis, selection, onPick }: NodeSearchProps) {
	const { t } = useI18n();
	const id = useId();
	const input = useRef<HTMLInputElement>(null);
	const list = useRef<HTMLUListElement>(null);
	/** Only matters under 64rem: the panel is always there above. */
	const [open, setOpen] = useState(false);
	const [criteria, setCriteria] = useState<Criteria>(NO_CRITERIA);
	/** The result last focused, until the criteria change. */
	const [focused, setFocused] = useState<string>();
	const selected = useSyncExternalStore(
		selection.subscribe,
		() => selection.get()?.id,
		() => undefined,
	);
	const { nodes } = analysis;
	const repo = analysis.source.name;
	const types = useMemo(() => searchTypes(nodes, repo), [nodes, repo]);
	const searching = isSearching(criteria);
	const found = useMemo(
		() => (isSearching(criteria) ? searchNodes(nodes, repo, criteria) : []),
		[nodes, repo, criteria],
	);
	const count = found.length ? t.searchCount(found.length) : t.noSearchResult;
	const has = (wanted: string | undefined) => found.some((node) => node.id === wanted);
	const tabStop = has(focused) ? focused : has(selected) ? selected : found[0]?.id;

	function apply(next: Criteria) {
		setCriteria(next);
		setFocused(undefined);
	}
	const change = (next: Partial<Criteria>) => apply({ ...criteria, ...next });

	const focusResult = (position: number) =>
		list.current?.querySelectorAll("button")[position]?.focus();

	function onFieldKeyDown(event: KeyboardEvent) {
		// Enter also ends the composition of an input method.
		if (event.nativeEvent.isComposing || found.length === 0) return;
		if (event.key !== "Enter" && event.key !== "ArrowDown") return;
		event.preventDefault();
		// Never chooses for the visitor.
		focusResult(found.findIndex((node) => node.id === tabStop));
	}

	function onResultKeyDown(event: KeyboardEvent, position: number) {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const last = found.length - 1;
		const target = {
			ArrowDown: Math.min(position + 1, last),
			ArrowUp: position - 1,
			Home: 0,
			End: last,
			Escape: -1,
		}[event.key];
		if (target === undefined) return;
		event.preventDefault();
		if (target < 0) input.current?.focus();
		else focusResult(target);
	}

	function choose(node: AnalysisNode) {
		// Folded first: what is shown next moves up, and is scrolled to where it ends up.
		flushSync(() => setOpen(false));
		onPick(node);
	}

	return (
		<search className="block space-y-3">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={`${id}-panel`}
				onClick={() => setOpen(!open)}
				className="flex min-h-12 w-full items-center gap-3 rounded-md border border-input bg-card px-3 py-2 text-left font-semibold lg:hidden"
			>
				<Chevron />
				<span>
					{t.searchToggle}
					{!open && searching ? <span className="block text-sm font-normal">{count}</span> : null}
				</span>
			</button>
			<div id={`${id}-panel`} className={`space-y-3 ${open ? "" : "hidden lg:block"}`}>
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
						enterKeyHint="search"
						value={criteria.text}
						onChange={(event) => change({ text: event.target.value })}
						onKeyDown={onFieldKeyDown}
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
					{searching ? (
						<button
							type="button"
							onClick={() => {
								apply(NO_CRITERIA);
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
					{searching ? count : null}
				</p>
				{found.length > 1 ? (
					<p id={`${id}-arrows`} className="text-sm text-muted-foreground pointer-coarse:hidden">
						{t.searchArrowsHelp}
					</p>
				) : null}
				{found.length > 0 ? (
					<ul
						ref={list}
						aria-label={t.searchResults}
						aria-describedby={found.length > 1 ? `${id}-arrows` : undefined}
						className="max-h-64 overflow-y-auto rounded-lg border border-input"
					>
						{found.map((node, position) => (
							<Result
								key={node.id}
								node={node}
								repo={repo}
								current={node.id === selected}
								tabbable={node.id === tabStop}
								onChoose={() => choose(node)}
								onFocus={() => setFocused(node.id)}
								onKeyDown={(event) => onResultKeyDown(event, position)}
							/>
						))}
					</ul>
				) : null}
			</div>
		</search>
	);
}
