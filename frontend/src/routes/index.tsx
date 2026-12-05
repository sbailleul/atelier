import { createFileRoute } from "@tanstack/react-router";

import { getHealth } from "../server/health";

export const Route = createFileRoute("/")({
	loader: () => getHealth(),
	component: Home,
});

function Home() {
	const status = Route.useLoaderData();
	return (
		<main>
			<h1>atelier</h1>
			<p>API : {status}</p>
		</main>
	);
}
