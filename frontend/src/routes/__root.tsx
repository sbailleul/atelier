import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";

import { VisitProvider } from "../analysis/visit";
import { CrashPage } from "../components/crash-page";
import { NotFoundPage } from "../components/not-found-page";
import { SiteFooter } from "../components/site-footer";
import { SiteHeader } from "../components/site-header";
import { BROWSER_COLORS, FAVICON_LINKS } from "../document-head";
import { Announcer } from "../i18n/announcer";
import { I18nProvider, useI18n } from "../i18n/context";
import { DEFAULT_LOCALE } from "../i18n/locale";
import { rememberLocale } from "../i18n/remember-locale";
import { analyzeRepository } from "../server/analyze";
import { getLocale } from "../server/locale";

import appCss from "../styles.css?url";

export const Route = createRootRoute({
	// Asked once per visit: the browser reuses the value rendered by the server.
	loader: () => getLocale(),
	staleTime: Infinity,
	// The same address is rendered in either language.
	headers: () => ({ Vary: "Accept-Language, Cookie" }),
	// No title here: each screen renders its own `<title>`, which follows the language.
	head: () => ({
		meta: [
			{
				charSet: "utf-8",
			},
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1",
			},
			...BROWSER_COLORS,
		],
		links: [
			...FAVICON_LINKS,
			{
				rel: "stylesheet",
				href: appCss,
			},
		],
	}),
	shellComponent: RootShell,
	notFoundComponent: NotFoundPage,
	errorComponent: CrashPage,
});

const analyze = (repo: string, signal: AbortSignal) => analyzeRepository({ data: repo, signal });

function RootShell({ children }: { children: React.ReactNode }) {
	const detected = Route.useLoaderData() ?? DEFAULT_LOCALE;
	return (
		<I18nProvider detected={detected} onChoose={rememberLocale}>
			<VisitProvider analyze={analyze}>
				<RootDocument>{children}</RootDocument>
			</VisitProvider>
		</I18nProvider>
	);
}

function RootDocument({ children }: { children: React.ReactNode }) {
	const { locale } = useI18n();
	return (
		<html lang={locale}>
			<head>
				<HeadContent />
			</head>
			<body>
				<Announcer>
					<SiteHeader />
					{children}
					<SiteFooter />
				</Announcer>

				<Scripts />
			</body>
		</html>
	);
}
