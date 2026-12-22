/**
 * The graph tab: waiting for the layout, then the drawing, its commands and the detail of the
 * selected node. Neither the library nor the engine is loaded before this is shown.
 */
import { CatchBoundary } from "@tanstack/react-router";
import {
	lazy,
	type Ref,
	Suspense,
	useEffect,
	useEffectEvent,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

import type { Analysis } from "../analysis/contract.ts";
import type { AnalysisIndex } from "../analysis/dependency-tree.ts";
import type { Selection, Store } from "../analysis/store.ts";
import { NodeDetail, selectionAnnouncement } from "../components/node-detail.tsx";
import { LINK } from "../components/ui.tsx";
import { useAnnounce } from "../i18n/announcer.tsx";
import { useI18n } from "../i18n/context.tsx";
import type { CanvasActions } from "./flow/graph-canvas.tsx";
import { workerEngine } from "./layout-worker.ts";
import { type Heights, layoutGraph, type Positions } from "./layout.ts";
import { cardClass, NodeLines } from "./node-card.tsx";
import { type NodeText, nodeText } from "./node-text.ts";

/** What the status region says: the name of a message, so that it follows the language. */
export type GraphStatus =
	| "announcePreparing"
	| "announceStillPreparing"
	| "announceGraphReady"
	| "graphFailed";

/** Nothing is shown before: a small graph does not flicker. */
export const INDICATOR_DELAY_MS = 300;
export const SLOW_DELAY_MS = 5000;

// Left out of the server bundle altogether.
const loadCanvas = (): Promise<typeof import("./flow/graph-canvas.tsx")> =>
	import.meta.env.SSR ? new Promise(() => {}) : import("./flow/graph-canvas.tsx");
const GraphCanvas = lazy(loadCanvas);

const FRAME =
	"relative h-[min(70vh,30rem)] min-h-90 overflow-hidden rounded-lg border border-input bg-background";
const CONTROL = "min-h-12 flex-1 rounded-md border border-input px-3 hover:bg-muted";

type Layout = { signature: string; positions?: Positions };

/** Renders every node off screen once per language, and reads the height the layout needs. */
function Measure(props: {
	analysis: Analysis;
	texts: ReadonlyMap<string, NodeText>;
	onMeasured: (heights: Heights) => void;
}) {
	const { analysis, texts, onMeasured } = props;
	const container = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const cards = [...container.current!.children] as HTMLElement[];
		onMeasured(new Map(analysis.nodes.map((node, i) => [node.id, cards[i]!.offsetHeight])));
		// `onMeasured` changes with `texts`: another language is measured again.
	}, [analysis, onMeasured]);
	// In `body`: the tab of the graph may be hidden, where nothing has a height.
	return createPortal(
		<div ref={container} aria-hidden="true" inert className="invisible fixed top-0 left-0 -z-10">
			{analysis.nodes.map((node) => (
				<div key={node.id} className={cardClass(node)}>
					<NodeLines node={node} text={texts.get(node.id)!} />
				</div>
			))}
		</div>,
		document.body,
	);
}

const never = () => () => {};

/** The heights of the nodes in the current language, and the positions they lead to. */
function useLayout(analysis: Analysis, texts: ReadonlyMap<string, NodeText>) {
	const [measured, setMeasured] = useState<{ texts: unknown; heights: Heights }>();
	const [layout, setLayout] = useState<Layout>();
	const [failed, setFailed] = useState(false);
	// Portals only exist in the browser.
	const inBrowser = useSyncExternalStore(
		never,
		() => true,
		() => false,
	);

	const onMeasured = useMemo(() => (heights: Heights) => setMeasured({ texts, heights }), [texts]);
	const heights = measured?.heights;
	// The same heights give the same layout: nothing to compute again.
	const signature = heights ? [...heights.values()].join() : undefined;
	const latestHeights = useEffectEvent(() => heights!);

	useEffect(() => {
		if (signature === undefined) return;
		const controller = new AbortController();
		// Starts the download of the drawing while the engine works.
		void loadCanvas().catch(() => {});
		const start = performance.now();
		layoutGraph(analysis, latestHeights(), workerEngine(controller.signal)).then(
			(positions) => {
				performance.measure("graph-layout", { start });
				setLayout({ signature, positions });
			},
			() => {
				if (!controller.signal.aborted) setFailed(true);
			},
		);
		// A new analysis, another language or leaving the page: the worker is terminated.
		return () => controller.abort();
	}, [analysis, signature]);

	return {
		failed,
		heights,
		positions: layout && layout.signature === signature ? layout.positions : undefined,
		measure:
			inBrowser && measured?.texts !== texts ? (
				<Measure analysis={analysis} texts={texts} onMeasured={onMeasured} />
			) : null,
	};
}

/** Indicator after 300 ms, one more sentence after 5 s, each announced once. */
function useWaiting(waiting: boolean, onStatus: (status: GraphStatus) => void) {
	const [stage, setStage] = useState<"quiet" | "shown" | "slow">("quiet");
	const announcedRef = useRef(false);
	const say = useEffectEvent(onStatus);

	useEffect(() => {
		if (!waiting) return;
		const shown = setTimeout(() => {
			setStage("shown");
			announcedRef.current = true;
			say("announcePreparing");
		}, INDICATOR_DELAY_MS);
		const slow = setTimeout(() => {
			setStage("slow");
			say("announceStillPreparing");
		}, SLOW_DELAY_MS);
		return () => {
			clearTimeout(shown);
			clearTimeout(slow);
			setStage("quiet");
		};
	}, [waiting]);

	/** Whether the start was announced, and forgets it: the end is only announced after it. */
	const takeAnnounced = () => {
		const announced = announcedRef.current;
		announcedRef.current = false;
		return announced;
	};

	return { stage, takeAnnounced };
}

export type GraphActions = {
	/** Brings the selected node into view and puts the focus on it, or on its detail. */
	show: (id: string) => void;
};

type GraphPanelProps = {
	ref?: Ref<GraphActions>;
	analysis: Analysis;
	index: AnalysisIndex;
	selection: Store<Selection>;
	/** Accessible name of the graph. */
	label: string;
	/** Its tab is the one on screen. */
	active: boolean;
	/** The layout is known. */
	onReady: () => void;
	onShowList: () => void;
	onShowInList: (id: string) => void;
	/** Announcements about the graph, apart from those of the analysis. */
	onStatus: (status: GraphStatus) => void;
};

export function GraphPanel(props: GraphPanelProps) {
	const { analysis, index, selection, label, active, onStatus, onReady } = props;
	const { t } = useI18n();
	const announceSelection = useAnnounce();
	const repo = analysis.source.name;
	const texts = useMemo(
		() => new Map(analysis.nodes.map((node) => [node.id, nodeText(t, node, repo, index)])),
		[analysis, t, repo, index],
	);
	const { failed, heights, positions, measure } = useLayout(analysis, texts);
	const ready = positions !== undefined && !failed;
	const { stage, takeAnnounced } = useWaiting(!ready && !failed, onStatus);
	const canvas = useRef<CanvasActions>(null);
	const zoom = useRef<number>(undefined);
	const frame = useRef<HTMLDivElement>(null);
	const detail = useRef<HTMLDivElement>(null);
	const selected = useSyncExternalStore(
		selection.subscribe,
		() => selection.get()?.id,
		() => undefined,
	);
	const node = analysis.nodes.find((candidate) => candidate.id === selected);
	useImperativeHandle(props.ref, () => ({
		show(id) {
			if (canvas.current) return canvas.current.show(id);
			// No drawing, being prepared or failed: the detail of the selected node stands for it. The
			// first display brings the node into view.
			const shown = detail.current?.querySelector<HTMLElement>("#graph-node-detail");
			shown?.focus({ preventScroll: true });
			shown?.scrollIntoView({ block: "nearest" });
		},
	}));

	// The drawing needs the size of its frame: it waits for the tab to be on screen, then stays.
	const [drawn, setDrawn] = useState(false);
	if (ready && active && !drawn) setDrawn(true);
	if (!ready && drawn) setDrawn(false);

	const finished = useEffectEvent(() => {
		onReady();
		if (takeAnnounced()) onStatus("announceGraphReady");
	});
	const failedToDraw = useEffectEvent(() => onStatus("graphFailed"));
	useEffect(() => {
		if (ready) finished();
	}, [ready]);
	useEffect(() => {
		if (failed) failedToDraw();
	}, [failed]);

	function select(id: string | null, pointer: boolean) {
		const target = analysis.nodes.find((candidate) => candidate.id === id);
		selection.set(target ? { id: target.id } : null);
		announceSelection(target ? selectionAnnouncement(t, target, repo) : "");
		if (!target || !pointer || window.matchMedia("(min-width: 64rem)").matches) return;
		const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		requestAnimationFrame(() =>
			detail.current?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" }),
		);
	}

	const failure = <p className="p-4 text-center font-semibold">{t.graphFailed}</p>;
	const commands: [text: string, name: string | undefined, (actions: CanvasActions) => void][] = [
		[t.zoomIn, undefined, (actions) => actions.zoomIn()],
		[t.zoomOut, undefined, (actions) => actions.zoomOut()],
		[t.fit, undefined, (actions) => actions.fit()],
		["←", t.moveLeft, (actions) => actions.pan(-1, 0)],
		["↑", t.moveUp, (actions) => actions.pan(0, -1)],
		["↓", t.moveDown, (actions) => actions.pan(0, 1)],
		["→", t.moveRight, (actions) => actions.pan(1, 0)],
	];

	return (
		<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20.25rem]">
			{measure}
			<div className="min-w-0 space-y-3">
				<div
					ref={frame}
					role="group"
					aria-label={label}
					aria-busy={!ready && !failed}
					className={FRAME}
				>
					{failed ? (
						<div className="flex h-full items-center justify-center">{failure}</div>
					) : drawn && positions && heights ? (
						<CatchBoundary getResetKey={() => repo} errorComponent={() => failure}>
							<Suspense fallback={null}>
								<GraphCanvas
									ref={canvas}
									analysis={analysis}
									positions={positions}
									heights={heights}
									texts={texts}
									selection={selection}
									active={active}
									onSelect={select}
									zoomRef={zoom}
								/>
							</Suspense>
						</CatchBoundary>
					) : stage === "quiet" ? null : (
						<div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
							<p className="font-semibold">{t.preparingGraph}</p>
							<p>
								{t.layoutVolume(
									t.nodeCount(analysis.nodes.length),
									t.linkCount(analysis.edges.length),
								)}
							</p>
							{/* Indeterminate and decorative: no made up percentage. */}
							<div
								aria-hidden="true"
								className="h-2 w-48 animate-pulse rounded-full bg-primary motion-reduce:animate-none"
							/>
							{stage === "slow" ? <p>{t.slowLayout}</p> : null}
						</div>
					)}
				</div>
				{drawn ? (
					<div className="flex flex-wrap gap-2">
						{commands.map(([text, name, run]) => (
							<button
								key={text}
								type="button"
								aria-label={name}
								onClick={() => canvas.current && run(canvas.current)}
								// Arrows have a separate name. A text is never narrower than itself on one line.
								className={`${CONTROL} ${name ? "min-w-12" : "min-w-max"}`}
							>
								{text}
							</button>
						))}
					</div>
				) : null}
				{/* Stays in place once the graph is there, so that the focus on it is never lost. */}
				<p>
					<button type="button" onClick={props.onShowList} className={LINK}>
						{t.showList}
					</button>
				</p>
				<p className="text-sm text-muted-foreground">{t.legend}</p>
				{drawn ? (
					<p className="hidden text-sm text-muted-foreground pointer-coarse:block">{t.touchHelp}</p>
				) : null}
			</div>
			{drawn || node ? (
				<div
					ref={detail}
					onKeyDown={(event) => {
						if (event.key !== "Escape" || !node) return;
						const drawing = frame.current?.querySelector<HTMLElement>(
							`[data-node-id="${CSS.escape(node.id)}"]`,
						);
						// Without a drawn node to go back to, closing would lose the focus.
						if (!drawing) return;
						drawing.focus();
						select(null, false);
					}}
					className="min-w-0 lg:max-h-[min(70vh,30rem)] lg:overflow-y-auto"
				>
					{node ? (
						<NodeDetail
							id="graph-node-detail"
							node={node}
							repo={repo}
							index={index}
							linksOmitted={analysis.summary.omitted.edges > 0}
							onShowInList={() => props.onShowInList(node.id)}
						/>
					) : (
						<div className="my-2 space-y-2 rounded-lg border border-border bg-card p-3 text-sm">
							<h2 className="text-base font-semibold">{t.nodeDetails}</h2>
							<p>{t.noSelection}</p>
						</div>
					)}
				</div>
			) : null}
		</div>
	);
}
