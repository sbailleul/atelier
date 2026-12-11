import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { analysisOf } from "../analysis/fixtures.ts";
import { Announcer } from "../i18n/announcer";
import { I18nProvider } from "../i18n/context";
import { en } from "../i18n/en";
import type { Locale } from "../i18n/locale";
import { errorKind, FailurePage } from "./failure-page.tsx";
import { HomePage } from "./home-page.tsx";
import { PendingPage } from "./pending-page.tsx";
import { announcedCounts, ResultPage } from "./result-page.tsx";

const render = (locale: Locale, node: ReactNode) =>
	renderToStaticMarkup(
		<I18nProvider detected={locale}>
			<Announcer>{node}</Announcer>
		</I18nProvider>,
	)
		.replaceAll("&#x27;", "'")
		.replace(/<\/?span[^>]*>/g, "");

const nothing = () => {};

test("the home page has a labelled and described field, and the title of the hand-off", () => {
	const html = render("fr", <HomePage initialUrl="" onSubmit={nothing} />);
	expect(html).toContain("<title>Comprendre les workflows d'un dépôt · atelier</title>");
	const id = /<label for="([^"]+)"/.exec(html)![1];
	expect(html).toMatch(new RegExp(`<input[^>]*id="${id}" type="url"`));
	expect(html).toContain(`aria-describedby="${id}-help"`);
	expect(html).not.toContain('aria-invalid="');
	expect(html).toContain("<noscript>");
});

test("the pending page names the repository in its title and offers to cancel", () => {
	const html = render("en", <PendingPage repo="o/r" onCancel={nothing} />);
	expect(html).toContain("<title>Analyzing o/r · atelier</title>");
	expect(html).toContain("Analysis in progress");
	expect(html).toContain("JavaScript is required to analyze a repository.");
	expect(html).toMatch(/<button type="button"[^>]*>Cancel</);
});

test.each([
	[{}, "no_response"],
	[{ status: 500, code: "internal_error" }, "internal_error"],
	[{ status: 500 }, "internal_error"],
	[{ status: 418, code: "brand_new" }, "internal_error"],
	[{ status: 400, code: "invalid_repository_url" }, "internal_error"],
	[{ status: 404, code: "repository_not_found" }, "repository_not_found"],
	[{ status: 502, code: "provider_access_denied" }, "provider_access_denied"],
	[{ status: 503, code: "busy" }, "busy"],
] as const)("the failure %o shows %s", (failure, kind) => {
	expect(errorKind(failure)).toBe(kind);
});

const received = new Date(2026, 11, 5, 14, 0).getTime();

test.each([
	["rate_limited", 360, "Réessayez après 14:06 (heure locale).", "Réessayer"],
	["rate_limited", undefined, "Réessayez dans quelques minutes.", "Réessayer"],
	["provider_quota_exhausted", 90, "Réessayez après 14:02 (heure locale).", "Réessayer"],
	["provider_quota_exhausted", undefined, "Réessayez plus tard.", "Réessayer"],
	["busy", 10, "Réessayez dans 10 secondes.", "Réessayer"],
	["busy", undefined, "Réessayez dans quelques instants.", "Réessayer"],
	["analysis_timeout", undefined, "après 30 secondes", "Réessayer"],
	["provider_error", undefined, "Le dépôt n'a pas pu être lu.", "Réessayer"],
	["repository_not_found", undefined, "Impossible de lire o/r", "Analyser"],
	["repository_not_found", undefined, "Ce dépôt est inexistant ou privé.", "Analyser"],
	["provider_access_denied", undefined, "GitHub a refusé l'accès à o/r", "Analyser"],
	["internal_error", undefined, "Le service a rencontré une erreur.", "Réessayer"],
	["no_response", undefined, "Le service n'a pas répondu.", "Réessayer"],
	["invalid_request", undefined, "Rechargez la page, puis réessayez.", "Recharger la page"],
] as const)("error %s, retryAfter %s", (kind, retryAfter, message, action) => {
	const html = render(
		"fr",
		<FailurePage
			kind={kind}
			repo="o/r"
			retryAfter={retryAfter}
			receivedAt={received}
			initialUrl="https://github.com/o/r"
			onSubmit={nothing}
			onReload={nothing}
		/>,
	);
	expect(html).toContain(message);
	expect(html).toContain(`>${action}</button>`);
	expect(html).toContain('value="https://github.com/o/r"');
	expect(html.match(/<h1/g)).toHaveLength(1);
	const title = /<h1[^>]*>([^<]*)</.exec(html)![1];
	expect(html).toContain(`<title>${title} · atelier</title>`);
});

test.each([
	["fr", "Accès refusé", "Vérifiez l'adresse ou analysez un autre dépôt."],
	["en", "Access denied", "Check the address or analyze another repository."],
] as const)("a denied access gives no reason, in %s", (locale, title, advice) => {
	const html = render(
		locale,
		<FailurePage kind="provider_access_denied" repo="o/r" initialUrl="" onSubmit={nothing} />,
	);
	expect(html).toContain(`>${title}</h1>`);
	expect(html).toContain(advice);
	expect(html).not.toMatch(/inexistant|privé|does not exist|private/);
});

test("without workflows, offers another repository and nothing to send again", () => {
	const html = render(
		"fr",
		<FailurePage
			kind="no_workflows"
			repo="o/r"
			initialUrl="https://github.com/o/r"
			onSubmit={nothing}
			anotherRepository={<a href="/">Analyser un autre dépôt</a>}
		/>,
	);
	expect(html).toContain("o/r ne contient aucun workflow");
	expect(html).toContain(">Analyser un autre dépôt</a>");
	expect(html).not.toMatch(/<form|<input|<button/);
});

test.each([
	["complete", {}, ["1 workflow"]],
	["partial", { workflows: 2, missing: 3 }, ["2 workflows", "3 items not analyzed"]],
] as const)("announces only workflows and what is missing (%s)", (_name, counts, announced) => {
	const { summary } = analysisOf("o/r");
	const analysis = analysisOf("o/r", { summary: { ...summary, ...counts } });
	expect(announcedCounts(en, analysis)).toEqual(announced);
});

const homeLink = <a href="/">home</a>;

test("a result shows its source, counters and date", () => {
	const html = render("en", <ResultPage analysis={analysisOf("o/r")} homeLink={homeLink} />);
	expect(html).toContain("<title>o/r · atelier</title>");
	expect(html).toContain("Branch main · commit 0123456");
	expect(html).toContain("1 workflow · 1 unique dependency<");
	expect(html).toContain("Analyzed on Dec 5, 2026 at ");
	expect(html).not.toContain("Partial result");
});

test("marks the branch as untranslatable, even when its name is part of the sentence", () => {
	const source = { provider: "github", name: "o/r", branch: "a", revision: "0123456789", url: "" };
	const html = renderToStaticMarkup(
		<I18nProvider detected="en">
			<Announcer>
				<ResultPage analysis={analysisOf("o/r", { source })} homeLink={homeLink} />
			</Announcer>
		</I18nProvider>,
	);
	expect(html).toContain('Branch <span translate="no">a</span> · commit 0123456');
});

test("a partial result says so, with minimums and omitted workflows", () => {
	const analysis = analysisOf("o/r", {
		truncated: true,
		truncationCauses: ["node_limit"],
		summary: {
			workflows: 100,
			dependencies: 200,
			missing: 1021,
			omitted: { entrypoints: 21, dependencies: 1000, edges: 0 },
		},
	});
	const html = render("fr", <ResultPage analysis={analysis} homeLink={homeLink} />);
	expect(html).toContain("<title>o/r, résultat partiel · atelier</title>");
	expect(html).toContain(
		"100 workflows affichés sur 121 · au moins 1 200 dépendances uniques · 1 021 éléments non analysés",
	);
	expect(html).toContain("Résultat partiel</h2>");
});
