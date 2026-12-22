import type { AnalysisNode } from "../analysis/contract.ts";
import { nodeMark, shortStatus } from "../analysis/node-facts.ts";
import { useI18n } from "../i18n/context.tsx";
import { NodeBadge } from "./node-badge.tsx";

/** The short status of a node, with its shape, as written in the list and the search results. */
export function NodeStatus({ node }: { node: AnalysisNode }) {
	const { t } = useI18n();
	const status = shortStatus(node);
	if (!status) return null;
	const mark = nodeMark(node);
	// An image is expected: neutral, without a shape.
	if (!mark) return <span>{t.statuses[status]}</span>;
	// A limit (omitted dependencies) is not a failure: its own tone, its own shape.
	return (
		<span
			className={`flex items-center gap-1 font-semibold ${mark === "omitted" ? "text-limit" : "text-warning"}`}
		>
			<NodeBadge mark={mark} className="size-3.5 shrink-0" />
			{t.statuses[status]}
		</span>
	);
}
