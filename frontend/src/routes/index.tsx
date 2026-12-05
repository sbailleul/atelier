import { createFileRoute } from "@tanstack/react-router";

import { HealthPage } from "../components/health-page";
import { getHealth } from "../server/health";

export const Route = createFileRoute("/")({
	loader: () => getHealth(),
	component: Home,
});

function Home() {
	const status = Route.useLoaderData();
	return <HealthPage status={status} />;
}
