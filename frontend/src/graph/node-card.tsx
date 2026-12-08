/**
 * The content of a node. Rendered once off screen to measure its height, which the layout needs,
 * then in the graph with the same classes.
 */
import type { AnalysisNode } from "../analysis/contract.ts";
import { nodeState } from "../analysis/node-facts.ts";
import type { NodeText } from "./node-text.ts";

/** Outlines of the hand-off. The words carry the meaning, never the color or the line alone. */
function outline(node: AnalysisNode) {
	if (node.entrypoint) return "border-3 border-primary";
	const state = nodeState(node).kind;
	if (state === "image") return "border-2 border-dotted border-input";
	return state === "missing" ? "border-2 border-dashed border-warning" : "border border-input";
}

/** Width of `NODE_WIDTH`, height of `MIN_NODE_HEIGHT` at least. */
export const cardClass = (node: AnalysisNode) =>
	`flex w-44 min-h-15 flex-col justify-center rounded-md bg-card px-2 py-1 text-left text-xs leading-4 text-foreground wrap-anywhere ${outline(node)}`;

export function NodeLines({ text }: { text: NodeText }) {
	return (
		<>
			<span className="node-secondary text-muted-foreground">{text.kind}</span>
			<span translate="no" className="text-sm leading-5 font-semibold">
				{text.name}
			</span>
			{text.place ? (
				<span translate="no" className="node-secondary text-muted-foreground">
					{text.place}
				</span>
			) : null}
			{text.status ? <span className="node-secondary font-semibold">{text.status}</span> : null}
			{text.cycle ? <span className="node-secondary">{text.cycle}</span> : null}
		</>
	);
}
