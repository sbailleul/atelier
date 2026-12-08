import { BaseEdge, type EdgeProps, getBezierPath } from "@xyflow/react";
import { use, useSyncExternalStore } from "react";

import { NodeStoresContext } from "./dependency-node.tsx";

/** Arrowhead of a link that stands out: the library only draws those its edges declare. */
export const LINKED_MARKER = "graph-arrow-linked";

/** Same shape and units as the arrowheads of the library: it grows with the line. */
export function LinkedMarker() {
	return (
		<svg aria-hidden="true" className="absolute size-0">
			<defs>
				<marker
					id={LINKED_MARKER}
					viewBox="-10 -10 20 20"
					markerWidth="12.5"
					markerHeight="12.5"
					markerUnits="strokeWidth"
					orient="auto-start-reverse"
					refX="0"
					refY="0"
				>
					<polyline
						points="-5,-4 0,0 -5,4 -5,-4"
						strokeLinecap="round"
						strokeLinejoin="round"
						className="fill-primary stroke-primary"
					/>
				</marker>
			</defs>
		</svg>
	);
}

/** The curve of the library, thicker and in the primary color when it touches the pointed node. */
export function DependencyEdge(props: EdgeProps) {
	const stores = use(NodeStoresContext);
	if (!stores) throw new Error("DependencyEdge needs a NodeStoresContext");
	const { highlight } = stores;
	const { source, target, style, markerEnd } = props;
	const linked = useSyncExternalStore(highlight.subscribe, () => {
		const id = highlight.get();
		return id === source || id === target;
	});
	const [path] = getBezierPath(props);

	return (
		<g data-linked={linked || undefined}>
			<BaseEdge
				path={path}
				// The dashes stay: they tell the kind of the link.
				style={linked ? { ...style, stroke: "var(--color-primary)", strokeWidth: 3 } : style}
				markerEnd={linked ? `url(#${LINKED_MARKER})` : markerEnd}
			/>
		</g>
	);
}
