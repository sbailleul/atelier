import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { useVisit } from "../analysis/visit.tsx";
import { HomePage } from "../components/home-page.tsx";

export const Route = createFileRoute("/")({
	component: Home,
});

function Home() {
	const visit = useVisit();
	const navigate = useNavigate();
	return (
		<HomePage
			initialUrl={visit.lastUrl()}
			onSubmit={(url, repo) => {
				visit.sent(url);
				visit.refresh(repo);
				void navigate({ to: "/analyze", search: { repo } });
			}}
		/>
	);
}
