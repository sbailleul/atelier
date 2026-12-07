import { Handle, type NodeProps, Position } from "@xyflow/react";
import { createContext, use, useSyncExternalStore } from "react";

import type { GraphNode } from "../model.ts";
import type { FocusStore } from "./focus-store.ts";
import type { DependencyFlowNode } from "./to-flow.ts";

export const FocusContext = createContext<FocusStore | null>(null);

// Trial wording only: the product texts come with the dictionaries of ADR 0008.
function describe(node: GraphNode): string {
	const parts = [`${node.kind} ${node.name}`];
	if (node.version?.requested) parts.push(`version ${node.version.requested}`);
	if (node.entrypoint) parts.push("point d'entrée");
	parts.push(node.status === "analyzed" ? "analysé" : `non analysé : ${node.reason}`);
	return parts.join(", ");
}

export function DependencyNode({ id, data: { node } }: NodeProps<DependencyFlowNode>) {
	const store = use(FocusContext);
	if (!store) throw new Error("DependencyNode needs a FocusContext");
	const focused = useSyncExternalStore(store.subscribe, () => store.get().focused === id);
	const selected = useSyncExternalStore(store.subscribe, () => store.get().selected === id);

	return (
		<>
			<Handle type="target" position={Position.Left} isConnectable={false} />
			<button
				type="button"
				data-node-id={id}
				tabIndex={focused ? 0 : -1}
				aria-pressed={selected}
				aria-label={describe(node)}
				className={[
					"flex h-full w-full flex-col justify-center overflow-hidden rounded-lg border bg-white px-2 text-left text-xs text-gray-900",
					"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700",
					selected ? "ring-2 ring-blue-700 ring-offset-2" : "",
					node.entrypoint ? "border-3 border-blue-700" : "border-gray-500",
					node.status === "analyzed" ? "" : "border-dashed",
				].join(" ")}
			>
				<span className="text-gray-600">{node.kind}</span>
				<span className="font-semibold break-all">{node.name}</span>
				{node.status === "analyzed" ? null : <span>{node.reason}</span>}
			</button>
			<Handle type="source" position={Position.Right} isConnectable={false} />
		</>
	);
}
