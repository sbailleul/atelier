import {
	createRouter as createTanStackRouter,
	defaultStringifySearch,
} from "@tanstack/react-router";

import { CrashPage } from "./components/crash-page";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
	const router = createTanStackRouter({
		routeTree,
		scrollRestoration: true,
		defaultPreload: "intent",
		defaultPreloadStaleTime: 0,
		defaultErrorComponent: CrashPage,
		// `/analyse?repo=owner/repo` reads as is: a slash is legal in a query string.
		stringifySearch: (search) => defaultStringifySearch(search).replaceAll("%2F", "/"),
	});

	return router;
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
	interface StaticDataRouteOption {
		/** For pages that are not product screens. */
		hideHeader?: boolean;
	}
	interface HistoryState {
		/** The home field must be empty. */
		blank?: boolean;
	}
}
