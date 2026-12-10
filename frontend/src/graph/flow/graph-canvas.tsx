/** The drawing itself, with the rendering library: browser only, loaded when a graph is shown. */
import "@xyflow/react/base.css";
import { type AriaLabelConfig, ReactFlow, ReactFlowProvider, useReactFlow } from "@xyflow/react";
import {
	type KeyboardEvent,
	type Ref,
	type RefObject,
	useEffect,
	useEffectEvent,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
} from "react";

import type { Analysis } from "../../analysis/contract.ts";
import { createStore, type Selection, type Store } from "../../analysis/store.ts";
import { clampZoom, fitViewport, MAX_ZOOM, MIN_ZOOM, READABLE_ZOOM } from "../fit.ts";
import { createHighlight } from "../highlight.ts";
import { type Heights, MIN_NODE_HEIGHT, NODE_WIDTH, type Positions } from "../layout.ts";
import { createNavigator, isNavigationKey } from "../navigation.ts";
import type { NodeText } from "../node-text.ts";
import { DependencyEdge, LinkedMarker } from "./dependency-edge.tsx";
import { DependencyNode, NodeStoresContext } from "./dependency-node.tsx";
import { toFlowEdges, toFlowNodes } from "./to-flow.ts";

const nodeTypes = { dependency: DependencyNode };
const edgeTypes = { dependency: DependencyEdge };
const PAN_STEP = 120;
/** Room kept around a revealed node, for its focus outline and selection ring. */
const RING = 10;

/** The library's own descriptions are about editing, which is switched off: nothing to read. */
const SILENT: Partial<AriaLabelConfig> = {
	"node.a11yDescription.default": "",
	"node.a11yDescription.keyboardDisabled": "",
	"node.a11yDescription.ariaLiveMessage": () => "",
	"edge.a11yDescription.default": "",
	"handle.ariaLabel": "",
};

export type CanvasActions = {
	zoomIn: () => void;
	zoomOut: () => void;
	fit: () => void;
	/** Moves the view towards the left (`-1, 0`), the top (`0, -1`) and so on. */
	pan: (x: number, y: number) => void;
	/** Centers a node at a readable zoom and puts the focus on it. */
	show: (id: string) => void;
};

export type GraphCanvasProps = {
	analysis: Analysis;
	positions: Positions;
	heights: Heights;
	texts: ReadonlyMap<string, NodeText>;
	selection: Store<Selection>;
	/** Its tab is the one on screen. */
	active: boolean;
	onSelect: (id: string | null, pointer: boolean) => void;
	/** Zoom to keep, when the graph is drawn again after a change of language. */
	zoomRef: RefObject<number | undefined>;
	ref: Ref<CanvasActions>;
};

/** The node under the focus or the event, if any. */
const nodeId = (target: EventTarget) => (target as HTMLElement).dataset.nodeId;

/** The node under a pointer, which may be over one of its lines of text. */
const pointedId = (target: EventTarget | null) =>
	target instanceof Element
		? target.closest<HTMLElement>("[data-node-id]")?.dataset.nodeId
		: undefined;

export default function GraphCanvas(props: GraphCanvasProps) {
	return (
		<ReactFlowProvider>
			<Flow {...props} />
		</ReactFlowProvider>
	);
}

function Flow({
	analysis,
	positions,
	heights,
	texts,
	selection,
	active,
	onSelect,
	zoomRef,
	ref,
}: GraphCanvasProps) {
	const container = useRef<HTMLDivElement>(null);
	const cameFrom = useRef<string>(undefined);
	const flow = useReactFlow();

	const nodes = useMemo(
		() => toFlowNodes(analysis, positions, heights, texts),
		[analysis, positions, heights, texts],
	);
	const edges = useMemo(() => toFlowEdges(analysis), [analysis]);
	const move = useMemo(() => createNavigator(analysis), [analysis]);
	const [stores] = useState(() => ({
		focused: createStore(selection.get()?.id ?? analysis.nodes[0]?.id ?? ""),
		selection,
		highlight: createHighlight(selection),
	}));

	// The other links step back while some stand out: see `styles.css`.
	useEffect(() => {
		const apply = () => {
			const id = stores.highlight.get();
			// A node without a link has nothing to bring out: the others do not fade.
			const linked = edges.some((edge) => edge.source === id || edge.target === id);
			container.current?.toggleAttribute("data-highlighting", linked);
		};
		apply();
		return stores.highlight.subscribe(apply);
	}, [stores, edges]);

	// A hidden tab is left without a pointer event.
	useEffect(() => {
		if (!active) stores.highlight.hover(undefined);
	}, [active, stores]);

	const heightOf = (id: string) => heights.get(id) ?? MIN_NODE_HEIGHT;

	function pane() {
		const box = container.current!.getBoundingClientRect();
		return { width: box.width, height: box.height };
	}

	// Set by the program, so the bounds of the library do not apply to it.
	function view(x: number, y: number, zoom: number) {
		void flow.setViewport({ x, y, zoom: clampZoom(zoom) });
	}

	/** Puts a node in the middle of the width, at `height` (0 to 1) of the frame. */
	function center(id: string, height: number, zoom = flow.getViewport().zoom) {
		const position = positions.get(id);
		if (!position) return;
		const size = pane();
		view(
			size.width / 2 - (position.x + NODE_WIDTH / 2) * zoom,
			size.height * height - (position.y + heightOf(id) / 2) * zoom,
			zoom,
		);
	}

	function reveal(id: string) {
		const position = positions.get(id);
		if (!position) return;
		const { x, y, zoom } = flow.getViewport();
		const size = pane();
		const left = position.x * zoom + x;
		const top = position.y * zoom + y;
		const inside =
			left >= RING &&
			top >= RING &&
			left + NODE_WIDTH * zoom <= size.width - RING &&
			top + heightOf(id) * zoom <= size.height - RING;
		if (!inside) center(id, 0.5);
	}

	function fit() {
		const boxes = analysis.nodes.map((node) => ({
			...positions.get(node.id)!,
			width: NODE_WIDTH,
			height: heightOf(node.id),
			entrypoint: node.entrypoint,
		}));
		const { x, y, zoom } = fitViewport(boxes, pane());
		view(x, y, zoom);
	}

	const actions: CanvasActions = {
		zoomIn: () => void flow.zoomIn(),
		zoomOut: () => void flow.zoomOut(),
		fit,
		pan(dx, dy) {
			const { x, y, zoom } = flow.getViewport();
			view(x - dx * PAN_STEP, y - dy * PAN_STEP, zoom);
		},
		show(id) {
			center(id, 0.5, Math.max(flow.getViewport().zoom, READABLE_ZOOM));
			focusNode(id);
		},
	};
	useImperativeHandle(ref, () => actions);

	function focusNode(id: string) {
		stores.focused.set(id);
		// Every node is in the DOM.
		container.current
			?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(id)}"]`)
			?.focus({ preventScroll: true });
		container.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}

	/** First display: "Fit", or the same zoom on the node the visitor was on. */
	function frame() {
		const zoom = zoomRef.current;
		const id = selection.get()?.id;
		if (zoom !== undefined) center(id ?? stores.focused.get(), 0.5, zoom);
		else {
			fit();
			if (id !== undefined) reveal(id);
		}
	}

	// The drawing stays mounted under the hidden tab: back on screen, it shows the selected node,
	// which may have been picked in the list. The first display is framed by `onInit`.
	const showSelection = useEffectEvent(() => {
		const id = selection.get()?.id;
		if (id !== undefined) reveal(id);
	});
	useEffect(() => {
		if (active) showSelection();
	}, [active]);

	// A selection made in the list moves the tab stop.
	useEffect(
		() =>
			selection.subscribe(() => {
				const id = selection.get()?.id;
				if (id !== undefined) stores.focused.set(id);
			}),
		[selection, stores],
	);

	useEffect(() => {
		const element = container.current;
		if (!element) return;
		// One finger scrolls the page: the library's gesture handler never sees it. Adopted subject to
		// a try on a real iPhone and a real Android (ADR 0007).
		const stopSingleTouch = (event: TouchEvent) => {
			if (event.touches.length < 2) event.stopPropagation();
		};
		element.addEventListener("touchstart", stopSingleTouch, { capture: true });
		return () => element.removeEventListener("touchstart", stopSingleTouch, { capture: true });
	}, []);

	function onKeyDown(event: KeyboardEvent) {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const current = nodeId(event.target);
		if (event.key === "+") actions.zoomIn();
		else if (event.key === "-") actions.zoomOut();
		else if (event.key === "0") fit();
		else if (event.key === "Escape") {
			// A node focused by a click is from now on used with the keyboard.
			stores.highlight.focus(current);
			onSelect(null, false);
		} else if (current !== undefined && isNavigationKey(event.key)) {
			event.preventDefault();
			const target = move(current, event.key, cameFrom.current);
			if (event.key === "ArrowRight" && target !== current) cameFrom.current = current;
			reveal(target);
			focusNode(target);
		}
	}

	return (
		<NodeStoresContext value={stores}>
			<div
				ref={container}
				onKeyDown={onKeyDown}
				onFocus={(event) => {
					const id = nodeId(event.target);
					if (id === undefined) return;
					stores.focused.set(id);
					// A click or a tap also focuses: only the keyboard focus points at a node.
					const keyboard = event.target.matches(":focus-visible");
					stores.highlight.focus(keyboard ? id : undefined);
					if (keyboard) reveal(id);
				}}
				onBlur={(event) => {
					// From a node to the next, `onFocus` moves the highlight: clearing it first would
					// restyle every link twice at each arrow.
					if (pointedId(event.relatedTarget) === undefined) stores.highlight.focus(undefined);
				}}
				// On a move only: a view that slides under a resting mouse must not take over the focus.
				// A finger does not hover, and a drag is moving the view.
				onPointerMove={(event) => {
					if (event.pointerType === "touch" || event.buttons !== 0) return;
					stores.highlight.hover(pointedId(event.target));
				}}
				onPointerOut={(event) => {
					const left = pointedId(event.target);
					if (left !== undefined && left !== pointedId(event.relatedTarget)) {
						stores.highlight.hover(undefined);
					}
				}}
				className="graph-view h-full w-full"
			>
				<LinkedMarker />
				<ReactFlow
					nodes={nodes}
					edges={edges}
					nodeTypes={nodeTypes}
					edgeTypes={edgeTypes}
					ariaLabelConfig={SILENT}
					onInit={frame}
					onNodeClick={(event, { id }) => {
						stores.focused.set(id);
						const next = selection.get()?.id === id ? null : id;
						// A click made by the keyboard has no pointer to follow.
						const pointer = event.detail > 0;
						onSelect(next, pointer);
						// On a narrow screen the detail comes under the graph: keep the node at the top.
						if (next && pointer && !window.matchMedia("(min-width: 64rem)").matches) {
							center(id, 0.3);
						}
					}}
					onMove={(_, { zoom }) => {
						zoomRef.current = zoom;
						container.current?.toggleAttribute("data-compact", zoom < READABLE_ZOOM - 1e-6);
					}}
					minZoom={MIN_ZOOM}
					maxZoom={MAX_ZOOM}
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
		</NodeStoresContext>
	);
}
