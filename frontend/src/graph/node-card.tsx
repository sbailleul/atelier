/**
 * The content of a node. Rendered once off screen to measure its height, which the layout needs,
 * then in the graph with the same classes.
 */
import type { AnalysisNode } from "../analysis/contract.ts";
import { nodeState } from "../analysis/node-facts.ts";
import type { NodeText } from "./node-text.ts";

/**
 * Outlines of the hand-off: the thickness says "entry point", the style of the line says "analyzed
 * or not". The words and the mark carry the meaning, never the color or the line alone.
 */
function outline(node: AnalysisNode) {
	const state = nodeState(node).kind;
	if (state === "missing") {
		return `${node.entrypoint ? "border-3" : "border-2"} border-dashed border-warning`;
	}
	if (state === "image") return "border-2 border-dotted border-input";
	return node.entrypoint ? "border-3 border-star" : "border border-input";
}

/** The halo of the brightest star: decoration, the 3 px outline stays the reliable signal. */
const HALO = "shadow-[0_0_12px_var(--color-star-glow)]";

/**
 * An entry point that was not read has no halo: the dashed orange outline and the triangle say it
 * was not analyzed, a "brightest star" would contradict them.
 */
const shines = (node: AnalysisNode) => node.entrypoint && nodeState(node).kind !== "missing";

/** Width of `NODE_WIDTH`, height of `MIN_NODE_HEIGHT` at least. */
export const cardClass = (node: AnalysisNode) =>
	`flex w-44 min-h-15 flex-col justify-center rounded-md bg-card px-2 py-1 text-left text-xs leading-4 text-foreground wrap-anywhere ${outline(node)}${shines(node) ? ` ${HALO}` : ""}`;

/**
 * A four-pointed star in front of the name: 10 px, or 18 px for an entry point. Decorative, the
 * name and the status are written. Enlarged by `styles.css` when zoomed out.
 */
function NodeStar({ entrypoint }: { entrypoint: boolean }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 20 20"
			data-star={entrypoint ? "entrypoint" : "node"}
			className={`node-star shrink-0 fill-star ${entrypoint ? "size-4.5" : "size-2.5"}`}
		>
			<path d="M10 0C10.9 6.6 13.4 9.1 20 10C13.4 10.9 10.9 13.4 10 20C9.1 13.4 6.6 10.9 0 10C6.6 9.1 9.1 6.6 10 0z" />
		</svg>
	);
}

export function NodeLines({ node, text }: { node: AnalysisNode; text: NodeText }) {
	return (
		<>
			<span className="node-secondary text-muted-foreground">{text.kind}</span>
			<span className="flex items-center gap-1">
				<NodeStar entrypoint={node.entrypoint} />
				<span translate="no" className="text-sm leading-5 font-semibold">
					{text.name}
				</span>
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
