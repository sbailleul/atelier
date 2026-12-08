import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";

import { useVisit } from "../analysis/visit.tsx";
import { HomePage } from "../components/home-page.tsx";

export const Route = createFileRoute("/")({
	component: Home,
});

function Home() {
	const visit = useVisit();
	const navigate = useNavigate();
	// Set by "Analyze another repository", which asks for an empty field.
	const blank = useRouterState({ select: (state) => state.location.state.blank });
	return (
		<HomePage
			initialUrl={blank ? "" : visit.lastUrl()}
			onSubmit={(url, repo) => {
				visit.sent(url);
				visit.refresh(repo);
				void navigate({ to: "/analyse", search: { repo } });
			}}
		/>
	);
}
