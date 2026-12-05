import { createFileRoute } from "@tanstack/react-router";

import { getHealth } from "../server/health";

export const Route = createFileRoute("/")({
	loader: () => getHealth(),
	component: Home,
});

function Home() {
	const status = Route.useLoaderData();
	return (
		<main className="mx-auto max-w-2xl px-4 py-16">
			<h1 className="text-3xl font-bold">atelier</h1>
			<p className="mt-4">API : {status}</p>
		</main>
	);
}
