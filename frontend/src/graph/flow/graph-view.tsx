/** Browser only: loaded lazily inside `ClientOnly`. */
import { ReactFlow, ReactFlowProvider, useReactFlow } from "@xyflow/react";
import {
	type KeyboardEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";

import { layoutGraph, NODE_HEIGHT, NODE_WIDTH } from "../layout.ts";
import type { Graph } from "../model.ts";
import { createNavigator, isNavigationKey } from "../navigation.ts";
import { DependencyNode, FocusContext } from "./dependency-node.tsx";
import { createFocusStore } from "./focus-store.ts";
import { toFlowEdges, toFlowNodes } from "./to-flow.ts";

const nodeTypes = { dependency: DependencyNode };
export const MIN_ZOOM = 0.4;
const LARGE_GRAPH = 150;
const PAN_STEP = 120;

export type GraphViewProps = {
	graph: Graph;
	label: string;
	/** `onlyRenderVisibleElements` of the library. */
	onlyRenderVisible?: boolean;
	/** Candidate workaround for touch, not adopted: see docs/veille. */
	filterSingleTouch?: boolean;
};

export default function GraphView(props: GraphViewProps) {
	return (
		<ReactFlowProvider>
			<Flow {...props} />
		</ReactFlowProvider>
	);
}

function Flow({
	graph,
	label,
	onlyRenderVisible = false,
	filterSingleTouch = false,
}: GraphViewProps) {
	const container = useRef<HTMLDivElement>(null);
	const cameFrom = useRef<string>(undefined);
	const flow = useReactFlow();

	const { positions, nodes, edges, move } = useMemo(() => {
		const start = performance.now();
		const computed = layoutGraph(graph);
		performance.measure("graph-layout", { start });
		return {
			positions: computed,
			nodes: toFlowNodes(graph, computed),
			edges: toFlowEdges(graph),
			move: createNavigator(graph),
		};
	}, [graph]);
	const [store] = useState(() => createFocusStore(graph.nodes[0]?.id ?? ""));
	const { selected } = useSyncExternalStore(store.subscribe, store.get);

	useEffect(() => {
		const element = container.current;
		if (!element || !filterSingleTouch) return;
		// The library's gesture handler never sees a single finger, which then scrolls the page.
		const stopSingleTouch = (event: TouchEvent) => {
			if (event.touches.length < 2) event.stopPropagation();
		};
		element.addEventListener("touchstart", stopSingleTouch, { capture: true });
		return () => element.removeEventListener("touchstart", stopSingleTouch, { capture: true });
	}, [filterSingleTouch]);

	/** "Fit": everything, or entry points and first level at 0.6 or more on large graphs. */
	function fit() {
		const large = graph.nodes.length > LARGE_GRAPH;
		const entrypoints = new Set(graph.nodes.filter((n) => n.entrypoint).map((n) => n.id));
		const firstLevel = new Set(entrypoints);
		for (const edge of graph.edges) if (entrypoints.has(edge.from)) firstLevel.add(edge.to);
		void flow.fitView({
			nodes: large ? [...firstLevel].map((id) => ({ id })) : undefined,
			minZoom: large ? 0.6 : MIN_ZOOM,
			maxZoom: 1,
		});
	}

	function reveal(id: string) {
		const position = positions.get(id);
		const box = container.current?.getBoundingClientRect();
		if (!position || !box) return;
		const { x, y, zoom } = flow.getViewport();
		const left = position.x * zoom + x;
		const top = position.y * zoom + y;
		const inside =
			left >= 0 &&
			top >= 0 &&
			left + NODE_WIDTH * zoom <= box.width &&
			top + NODE_HEIGHT * zoom <= box.height;
		if (!inside) {
			void flow.setCenter(position.x + NODE_WIDTH / 2, position.y + NODE_HEIGHT / 2, { zoom });
		}
	}

	/** A node left out by `onlyRenderVisible` mounts a few frames after the viewport moved. */
	function focusNode(id: string, attempts = 10) {
		const button = container.current?.querySelector<HTMLElement>(
			`[data-node-id="${CSS.escape(id)}"]`,
		);
		if (button) button.focus({ preventScroll: true });
		else if (attempts > 0) requestAnimationFrame(() => focusNode(id, attempts - 1));
	}

	function onKeyDown(event: KeyboardEvent) {
		const current = (event.target as HTMLElement).dataset.nodeId;
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		if (event.key === "+") void flow.zoomIn();
		else if (event.key === "-") void flow.zoomOut();
		else if (event.key === "0") fit();
		else if (event.key === "Escape") store.set({ selected: null });
		else if (current !== undefined && isNavigationKey(event.key)) {
			event.preventDefault();
			const target = move(current, event.key, cameFrom.current);
			if (event.key === "ArrowRight" && target !== current) cameFrom.current = current;
			store.set({ focused: target });
			reveal(target);
			focusNode(target);
		}
	}

	function panBy(dx: number, dy: number) {
		const { x, y, zoom } = flow.getViewport();
		void flow.setViewport({ x: x + dx, y: y + dy, zoom });
	}

	const controls: [string, string, () => void][] = [
		["Zoom +", "Zoom +", () => void flow.zoomIn()],
		["Zoom −", "Zoom −", () => void flow.zoomOut()],
		["Ajuster", "Ajuster", fit],
		["←", "Déplacer à gauche", () => panBy(PAN_STEP, 0)],
		["↑", "Déplacer vers le haut", () => panBy(0, PAN_STEP)],
		["↓", "Déplacer vers le bas", () => panBy(0, -PAN_STEP)],
		["→", "Déplacer à droite", () => panBy(-PAN_STEP, 0)],
	];

	return (
		<FocusContext value={store}>
			<div
				ref={container}
				role="group"
				aria-label={label}
				onKeyDown={onKeyDown}
				onFocus={(event) => {
					const id = (event.target as HTMLElement).dataset.nodeId;
					if (id === undefined) return;
					store.set({ focused: id });
					if (event.target.matches(":focus-visible")) reveal(id);
				}}
				className="graph-view h-[min(70vh,480px)] min-h-[360px] border border-gray-300"
			>
				<ReactFlow
					nodes={nodes}
					edges={edges}
					nodeTypes={nodeTypes}
					onInit={fit}
					onNodeClick={(_, { id }) => {
						store.set({ focused: id, selected: store.get().selected === id ? null : id });
					}}
					onlyRenderVisibleElements={onlyRenderVisible}
					minZoom={MIN_ZOOM}
					// Read only, and the library's own keyboard handling is switched off.
					nodesDraggable={false}
					nodesConnectable={false}
					nodesFocusable={false}
					edgesFocusable={false}
					elementsSelectable={false}
					disableKeyboardA11y
					deleteKeyCode={null}
					selectionKeyCode={null}
					multiSelectionKeyCode={null}
					panActivationKeyCode={null}
					zoomActivationKeyCode={null}
					// The wheel and one finger belong to the page.
					zoomOnScroll={false}
					zoomOnDoubleClick={false}
					preventScrolling={false}
				/>
			</div>
			<div className="mt-2 flex flex-wrap gap-2">
				{controls.map(([text, name, run]) => (
					<button
						key={name}
						type="button"
						aria-label={name}
						onClick={run}
						className="min-h-12 min-w-12 rounded-lg border border-gray-500 px-3"
					>
						{text}
					</button>
				))}
			</div>
			<p role="status" className="mt-2 text-sm break-all">
				{selected === null ? "Aucun nœud sélectionné." : `Sélection : ${selected}`}
			</p>
		</FocusContext>
	);
}
