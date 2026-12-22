import { Handle, type NodeProps, Position } from "@xyflow/react";
import { createContext, use, useSyncExternalStore } from "react";

import type { Selection, Store } from "../../analysis/store.ts";
import { NodeBadge } from "../../components/node-badge.tsx";
import type { Highlight } from "../highlight.ts";
import { cardClass, NodeLines } from "../node-card.tsx";
import type { DependencyFlowNode } from "./to-flow.ts";

export type NodeStores = {
	focused: Store<string>;
	selection: Store<Selection>;
	/** Read by the links only: pointing at a node re-renders no node. */
	highlight: Highlight;
};

export const NodeStoresContext = createContext<NodeStores | null>(null);

export function DependencyNode({ id, data: { node, text } }: NodeProps<DependencyFlowNode>) {
	const stores = use(NodeStoresContext);
	if (!stores) throw new Error("DependencyNode needs a NodeStoresContext");
	const { focused, selection } = stores;
	const tabbable = useSyncExternalStore(focused.subscribe, () => focused.get() === id);
	const selected = useSyncExternalStore(selection.subscribe, () => selection.get()?.id === id);

	return (
		<>
			<Handle type="target" position={Position.Left} isConnectable={false} />
			<button
				type="button"
				data-node-id={id}
				tabIndex={tabbable ? 0 : -1}
				aria-pressed={selected}
				aria-label={text.label}
				// The focus outline moves out of the way of the selection ring.
				className={`${cardClass(node)} h-full aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-2 aria-pressed:ring-offset-background aria-pressed:focus-visible:outline-offset-6`}
			>
				<NodeLines node={node} text={text} />
				{/*
				 * Centered on the corner: the button is not positioned, so these offsets are from the
				 * box of the node, whatever the width of its border. Enlarged by `styles.css`.
				 */}
				{text.mark ? (
					<NodeBadge mark={text.mark} className="node-badge absolute -top-2.5 -right-2.5 size-5" />
				) : null}
			</button>
			<Handle type="source" position={Position.Right} isConnectable={false} />
		</>
	);
}
