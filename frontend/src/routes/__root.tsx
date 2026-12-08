import { createRootRoute, HeadContent, Scripts, useMatches } from "@tanstack/react-router";

import { NotFoundPage } from "../components/not-found-page";
import { SiteHeader } from "../components/site-header";
import { I18nProvider, useI18n } from "../i18n/context";
import { DEFAULT_LOCALE } from "../i18n/locale";
import { rememberLocale } from "../i18n/remember-locale";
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
		],
		links: [
			{
				rel: "stylesheet",
				href: appCss,
			},
		],
	}),
	shellComponent: RootShell,
	notFoundComponent: NotFoundPage,
});

function RootShell({ children }: { children: React.ReactNode }) {
	const detected = Route.useLoaderData() ?? DEFAULT_LOCALE;
	return (
		<I18nProvider detected={detected} onChoose={rememberLocale}>
			<RootDocument>{children}</RootDocument>
		</I18nProvider>
	);
}

function RootDocument({ children }: { children: React.ReactNode }) {
	const { locale } = useI18n();
	const hideHeader = useMatches({
		select: (matches) => matches.some((match) => match.staticData.hideHeader),
	});
	return (
		<html lang={locale}>
			<head>
				<HeadContent />
			</head>
			<body>
				{hideHeader ? null : <SiteHeader />}
				{children}

				<Scripts />
			</body>
		</html>
	);
}
