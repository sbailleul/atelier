/**
 * Nested list of the workflows and their dependencies: the accessible equivalent of the graph.
 * Native `details` and lists, no ARIA `tree`.
 */
import {
	type KeyboardEvent,
	memo,
	type Ref,
	useId,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";

import type { Analysis, AnalysisNode } from "../analysis/contract.ts";
import { buildTree, firstRows, indexAnalysis, type Row } from "../analysis/dependency-tree.ts";
import { nodeOrigin, nodeState, nodeType, reference } from "../analysis/node-facts.ts";
import { createStore, type Selection, type Store } from "../analysis/store.ts";
import { useAnnounce } from "../i18n/announcer.tsx";
import { useI18n } from "../i18n/context.tsx";
import { NodeDetail, selectionAnnouncement } from "./node-detail.tsx";
import { NodeStatus } from "./node-status.tsx";
import { Chevron } from "./ui.tsx";

/** Deeper levels stop being indented, so that 320 px stay readable. */
const INDENTED_LEVELS = 5;

/**
 * The marker of a stage of the trail: a round beacon, or the star of the open occurrence. Its shape
 * says the selection, not its color; the button says it too, with `aria-expanded`.
 */
function Beacon({ open }: { open: boolean }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 12 12"
			data-beacon={open ? "star" : "dot"}
			className="absolute top-3.5 left-0 size-3"
		>
			{open ? (
				<path d="M6 0l1.5 4.5L12 6 7.5 7.5 6 12 4.5 7.5 0 6l4.5-1.5z" className="fill-star" />
			) : (
				<circle cx="6" cy="6" r="4" className="fill-edge" />
			)}
		</svg>
	);
}

type Controls = {
	repo: string;
	selection: Store<Selection>;
	/** The occurrence whose detail is open: one at a time. */
	openRow: () => string | undefined;
	toggle: (row: Row) => void;
	renderDetail: (node: AnalysisNode, id: string) => React.ReactNode;
};

/** The props of the button that opens the detail of an occurrence. */
function useDisclosure(row: Row, controls: Controls) {
	const detailId = `${useId()}-detail`;
	// Each row only follows its own state: a selection does not render the whole list again.
	const open = useSyncExternalStore(
		controls.selection.subscribe,
		() => controls.openRow() === row.key,
		() => false,
	);
	return {
		open,
		detailId,
		button: {
			type: "button" as const,
			"data-row": row.key,
			"aria-expanded": open,
			"aria-controls": open ? detailId : undefined,
			onClick: () => controls.toggle(row),
		},
	};
}

const Rows = memo(function Rows(props: { rows: Row[]; level: number; controls: Controls }) {
	const { rows, level, controls } = props;
	if (rows.length === 0) return null;
	return (
		// Each item indents by its own trail: past the last level, the list takes that back.
		<ul className={level <= INDENTED_LEVELS ? undefined : "-ml-5"}>
			{rows.map((row) => (
				<Dependency key={row.key} row={row} level={level} controls={controls} />
			))}
		</ul>
	);
});

function Dependency({ row, level, controls }: { row: Row; level: number; controls: Controls }) {
	const { t } = useI18n();
	const { open, detailId, button } = useDisclosure(row, controls);
	const { node } = row;
	const origin = nodeOrigin(node, controls.repo);
	const type = t.types[nodeType(node, controls.repo)];
	const facts = origin ? `${type} · ${t.origins[origin]}` : type;
	const factsId = `${useId()}-facts`;
	return (
		// The vertical stroke joins a beacon to the next one; the last of a level ends on its own.
		<li className="relative py-1 pl-5 not-last:before:absolute not-last:before:top-5 not-last:before:bottom-0 not-last:before:left-1.25 not-last:before:w-0.5 not-last:before:bg-edge">
			<Beacon open={open} />
			<button
				{...button}
				// Tabbing through the list says the status, as in the graph.
				aria-describedby={factsId}
				className="flex min-h-8 max-w-full items-center gap-2 rounded-md text-left font-medium hover:bg-muted"
			>
				<Chevron />
				<span translate="no" className="min-w-0 wrap-anywhere">
					{reference(node, controls.repo)}
				</span>
			</button>
			<p id={factsId} className="flex flex-wrap gap-x-2 pl-5 text-sm text-muted-foreground">
				<span>{facts}</span>
				<NodeStatus node={node} />
				{row.cycle ? <span>{t.cycleAbove}</span> : null}
				{row.repeated ? <span>{t.dependenciesShownAbove}</span> : null}
			</p>
			{open ? controls.renderDetail(node, detailId) : null}
			<Rows rows={row.children} level={level + 1} controls={controls} />
		</li>
	);
}

function Workflow({ row, controls }: { row: Row; controls: Controls }) {
	const { t } = useI18n();
	const { open, detailId, button } = useDisclosure(row, controls);
	const { node } = row;
	const state = nodeState(node);
	return (
		<li>
			<details open className="rounded-lg border border-border bg-card">
				<summary className="cursor-pointer rounded-lg p-3 wrap-anywhere">
					<span translate="no" className="font-semibold">
						{node.name}
					</span>
					<span className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
						{node.path ? <span translate="no">{node.path}</span> : null}
						{/* The dependencies of what was not read are unknown: no count. */}
						{state.kind === "analyzed" ? (
							<span>
								{(state.omitted ? t.directDependenciesShown : t.directDependencies)(
									row.children.length,
								)}
							</span>
						) : null}
						<NodeStatus node={node} />
					</span>
				</summary>
				<div className="px-3 pb-3">
					<button
						{...button}
						aria-label={t.nodeDetailsOf(node.name)}
						className="flex min-h-8 items-center gap-2 rounded-md text-sm text-primary underline underline-offset-4"
					>
						<Chevron />
						{t.nodeDetails}
					</button>
					{open ? controls.renderDetail(node, detailId) : null}
					<Rows rows={row.children} level={1} controls={controls} />
				</div>
			</details>
		</li>
	);
}

export type ListActions = {
	/** Unfolds what hides the first occurrence of a node, selects it and puts the focus on it. */
	show: (id: string) => void;
};

type DependencyListProps = {
	analysis: Analysis;
	/** Shared with the graph. */
	selection?: Store<Selection>;
	ref?: Ref<ListActions>;
};

export function DependencyList({ analysis, selection: shared, ref }: DependencyListProps) {
	const { t } = useI18n();
	const announce = useAnnounce();
	const titleId = useId();
	const section = useRef<HTMLElement>(null);
	const [own] = useState(() => createStore<Selection>(null));
	const selection = shared ?? own;
	const { index, tree, first } = useMemo(() => {
		const lookups = indexAnalysis(analysis);
		const built = buildTree(analysis.nodes, lookups);
		return { index: lookups, tree: built, first: firstRows(built) };
	}, [analysis]);
	const repo = analysis.source.name;

	const controls = useMemo<Controls>(() => {
		const openRow = () => {
			const selected = selection.get();
			return selected ? (selected.row ?? first.get(selected.id)) : undefined;
		};
		return {
			repo,
			selection,
			openRow,
			toggle(row) {
				const closing = openRow() === row.key;
				selection.set(closing ? null : { id: row.node.id, row: row.key });
				announce(closing ? "" : selectionAnnouncement(t, row.node, repo));
			},
			renderDetail: (node, id) => (
				<NodeDetail
					id={id}
					node={node}
					repo={repo}
					index={index}
					linksOmitted={analysis.summary.omitted.edges > 0}
				/>
			),
		};
	}, [analysis, announce, first, index, repo, selection, t]);

	const toggleOf = (key: string) =>
		section.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`);

	useImperativeHandle(ref, () => ({
		show(id) {
			const key = first.get(id);
			const toggle = key === undefined ? undefined : toggleOf(key);
			if (!toggle) return;
			const group = toggle.closest("details");
			if (group) group.open = true;
			// The detail has to be there for the page to be long enough to scroll to it.
			flushSync(() => selection.set({ id, row: key }));
			toggle.focus({ preventScroll: true });
			// At the top of the window, so that its detail shows under it.
			toggle.scrollIntoView({ block: "start" });
		},
	}));

	// Escape closes the detail; the focus goes back to its button if it was inside.
	const onKeyDown = (event: KeyboardEvent) => {
		const key = controls.openRow();
		if (event.key !== "Escape" || key === undefined) return;
		const toggle = toggleOf(key);
		const detail = toggle?.getAttribute("aria-controls");
		if (detail && document.getElementById(detail)?.contains(document.activeElement)) {
			toggle?.focus();
		}
		selection.set(null);
		announce("");
	};

	return (
		<section ref={section} aria-labelledby={titleId} onKeyDown={onKeyDown} className="space-y-3">
			<h2 id={titleId} className="text-xl font-semibold">
				{t.listTitle}
			</h2>
			<ul className="space-y-3">
				{tree.workflows.map((row) => (
					<Workflow key={row.key} row={row} controls={controls} />
				))}
			</ul>
			{tree.unlinked.length > 0 ? (
				<>
					<h3 className="font-semibold">{t.unlinkedTitle}</h3>
					<Rows rows={tree.unlinked} level={1} controls={controls} />
				</>
			) : null}
		</section>
	);
}
