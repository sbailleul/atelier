import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useMemo } from "react";

import { denseGraph, layeredGraph, smallGraph } from "../lab/synthetic-graph.ts";

import baseCss from "@xyflow/react/base.css?url";

// Imported on demand: the rendering library is never evaluated by the server.
const GraphView = lazy(() => import("../graph/flow/graph-view.tsx"));

type LabSearch = {
	size?: "large" | "dense";
	cull?: "on";
	touch?: "filtered";
};

/**
 * Trial page of ADR 0007, with made-up data. Not a product screen: to be removed by the pull
 * request that brings the real result page.
 */
export const Route = createFileRoute("/lab/graph")({
	validateSearch: (search): LabSearch => ({
		size: search.size === "large" || search.size === "dense" ? search.size : undefined,
		cull: search.cull === "on" ? "on" : undefined,
		touch: search.touch === "filtered" ? "filtered" : undefined,
	}),
	head: () => ({
		meta: [{ title: "Essai du graphe · atelier" }, { name: "robots", content: "noindex" }],
		links: [{ rel: "stylesheet", href: baseCss }],
	}),
	// A French trial page, outside the translated product screens.
	staticData: { hideHeader: true },
	component: LabGraph,
});

const documents = { small: smallGraph, large: layeredGraph, dense: denseGraph };

function Placeholder() {
	return (
		<div className="flex h-[min(70vh,480px)] min-h-[360px] items-center justify-center border border-gray-300">
			Chargement du graphe…
		</div>
	);
}

function LabGraph() {
	const { size, cull, touch } = Route.useSearch();
	const graph = useMemo(() => documents[size ?? "small"](), [size]);
	const label = `Graphe d'essai : ${graph.nodes.length} nœuds, ${graph.edges.length} liens`;

	return (
		<main lang="fr" className="mx-auto max-w-5xl p-4">
			<h1 className="text-2xl font-bold">Essai du rendu du graphe (données synthétiques)</h1>
			<p className="my-2">{label}</p>
			<button type="button" className="my-2 underline">
				Avant le graphe
			</button>
			<ClientOnly fallback={<Placeholder />}>
				<Suspense fallback={<Placeholder />}>
					<GraphView
						key={`${size}-${cull}-${touch}`}
						graph={graph}
						label={label}
						onlyRenderVisible={cull === "on"}
						filterSingleTouch={touch === "filtered"}
					/>
				</Suspense>
			</ClientOnly>
			{/* Room to scroll the page with one finger. */}
			<div className="h-screen" />
		</main>
	);
}
