/**
 * Nested list of the workflows and their dependencies: the accessible equivalent of the graph.
 * Native `details` and lists, no ARIA `tree`.
 */
import { type KeyboardEvent, useId, useMemo, useState } from "react";

import type { Analysis, AnalysisNode } from "../analysis/contract.ts";
import { buildTree, indexAnalysis, type Row } from "../analysis/dependency-tree.ts";
import { nodeOrigin, nodeType, reference, shortStatus } from "../analysis/node-facts.ts";
import { useAnnounce } from "../i18n/announcer.tsx";
import { useI18n } from "../i18n/context.tsx";
import { NodeDetail, selectionAnnouncement } from "./node-detail.tsx";

/** Deeper levels stop being indented, so that 320 px stay readable. */
const INDENTED_LEVELS = 5;

/** One detail open at a time, under the occurrence that was activated. */
type Selection = { key: string; toggle: string; detail: string } | null;

type Controls = {
	repo: string;
	selection: Selection;
	toggle: (node: AnalysisNode, selection: NonNullable<Selection>) => void;
	renderDetail: (node: AnalysisNode, id: string) => React.ReactNode;
};

/** The props of the button that opens the detail of an occurrence. */
function useDisclosure(row: Row, controls: Controls) {
	const id = useId();
	const ids = { key: row.key, toggle: `${id}-toggle`, detail: `${id}-detail` };
	const open = controls.selection?.key === row.key;
	return {
		open,
		detailId: ids.detail,
		button: {
			id: ids.toggle,
			type: "button" as const,
			"aria-expanded": open,
			"aria-controls": open ? ids.detail : undefined,
			onClick: () => controls.toggle(row.node, ids),
		},
	};
}

function Chevron() {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 12 12"
			className="size-3 shrink-0 fill-current in-aria-expanded:rotate-90"
		>
			<path d="M3 1l6 5-6 5z" />
		</svg>
	);
}

function Status({ node }: { node: AnalysisNode }) {
	const { t } = useI18n();
	const status = shortStatus(node);
	if (!status) return null;
	// An image is expected: neutral. The words carry the meaning, not the color.
	return (
		<span className={status === "containerImage" ? undefined : "font-semibold text-warning"}>
			{t.statuses[status]}
		</span>
	);
}

function Rows({ rows, level, controls }: { rows: Row[]; level: number; controls: Controls }) {
	if (rows.length === 0) return null;
	return (
		<ul className={level <= INDENTED_LEVELS ? "border-l border-border pl-3" : "border-l-0 pl-0"}>
			{rows.map((row) => (
				<Dependency key={row.key} row={row} level={level} controls={controls} />
			))}
		</ul>
	);
}

function Dependency({ row, level, controls }: { row: Row; level: number; controls: Controls }) {
	const { t } = useI18n();
	const { open, detailId, button } = useDisclosure(row, controls);
	const { node } = row;
	const origin = nodeOrigin(node, controls.repo);
	const type = t.types[nodeType(node, controls.repo)];
	const facts = origin ? `${type} · ${t.origins[origin]}` : type;
	return (
		<li className="py-1">
			<button
				{...button}
				className="flex min-h-8 max-w-full items-center gap-2 rounded-md text-left font-medium hover:bg-muted"
			>
				<Chevron />
				<span translate="no" className="min-w-0 wrap-anywhere">
					{reference(node, controls.repo)}
				</span>
			</button>
			<p className="flex flex-wrap gap-x-2 pl-5 text-sm text-muted-foreground">
				<span>{facts}</span>
				<Status node={node} />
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
	return (
		<li>
			<details open className="rounded-lg border border-border bg-card">
				<summary className="cursor-pointer rounded-lg p-3 wrap-anywhere">
					<span translate="no" className="font-semibold">
						{node.name}
					</span>
					<span className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
						{node.path ? <span translate="no">{node.path}</span> : null}
						<span>{t.directDependencies(row.children.length)}</span>
						<Status node={node} />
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

export function DependencyList({ analysis }: { analysis: Analysis }) {
	const { t } = useI18n();
	const announce = useAnnounce();
	const titleId = useId();
	const [selection, setSelection] = useState<Selection>(null);
	const { index, tree } = useMemo(() => {
		const lookups = indexAnalysis(analysis);
		return { index: lookups, tree: buildTree(analysis.nodes, lookups) };
	}, [analysis]);
	const repo = analysis.source.name;
	const controls: Controls = {
		repo,
		selection,
		toggle(node, next) {
			const closing = selection?.key === next.key;
			setSelection(closing ? null : next);
			announce(closing ? "" : selectionAnnouncement(t, node, repo));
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

	// Escape closes the detail; the focus goes back to its button if it was inside.
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== "Escape" || !selection) return;
		if (document.getElementById(selection.detail)?.contains(document.activeElement)) {
			document.getElementById(selection.toggle)?.focus();
		}
		setSelection(null);
		announce("");
	};

	return (
		<section aria-labelledby={titleId} onKeyDown={onKeyDown} className="space-y-3">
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
