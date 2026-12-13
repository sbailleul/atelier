import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import type { Analysis } from "../analysis/contract.ts";
import { analysisOf } from "../analysis/fixtures.ts";
import { readFromFixture } from "../analysis/stored-snapshot.ts";
import { Announcer } from "../i18n/announcer";
import { I18nProvider } from "../i18n/context";
import type { Locale } from "../i18n/locale";
import { ResultPage } from "./result-page.tsx";
import { RemovalContact } from "./snapshot-actions.tsx";
import { SnapshotFailurePage } from "./snapshot-failure-page.tsx";
import { SnapshotPendingPage } from "./snapshot-pending-page.tsx";

const render = (locale: Locale, node: ReactNode) =>
	renderToStaticMarkup(
		<I18nProvider detected={locale}>
			<Announcer>{node}</Announcer>
		</I18nProvider>,
	)
		.replaceAll("&#x27;", "'")
		.replaceAll("&amp;", "&")
		.replace(/<\/?span[^>]*>/g, "");

const homeLink = <a href="/">home</a>;
const snapshot = { expiresAt: "2027-03-10T14:00:00Z", analyzeNow: <a href="/analyze">now</a> };

test("the loading page is what the server renders: title, message, no way to cancel", () => {
	const html = render("fr", <SnapshotPendingPage />);
	expect(html).toContain("<title>Chargement de l'instantané · atelier</title>");
	expect(html).toContain("<h1");
	expect(html).toContain("Vérification de l'instantané… Cela peut prendre jusqu'à 30 secondes.");
	expect(html).toContain("<noscript><p>JavaScript est nécessaire pour afficher un instantané.</p>");
	expect(html).toContain('aria-hidden="true"');
	expect(html).not.toContain("<button");
});

const received = new Date(2026, 11, 5, 14, 0).getTime();

test.each([
	["unavailable", 360, "Le lien n'est pas perdu : réessayez après 14:06 (heure locale)."],
	["unavailable", undefined, "Le lien n'est pas perdu : réessayez plus tard."],
	["limited", 360, "Le lien n'est pas perdu : réessayez après 14:06 (heure locale)."],
	["limited", undefined, "Le lien n'est pas perdu : réessayez plus tard."],
] as const)("%s, retryAfter %s, in French", (kind, retryAfter, sentence) => {
	const html = render(
		"fr",
		<SnapshotFailurePage kind={kind} retryAfter={retryAfter} receivedAt={received} />,
	);
	expect(html).toContain(sentence);
	expect(html).toContain(">Réessayer</button>");
});

test.each([
	[
		"fr",
		"unavailable",
		"Instantané indisponible",
		"Impossible de vérifier l'instantané pour le moment",
	],
	["fr", "limited", "Limite de consultation atteinte", "Patientez avant d'ouvrir cet instantané"],
	["fr", "failed", "Instantané indisponible", "Impossible d'afficher l'instantané"],
	["en", "unavailable", "Snapshot unavailable", "The snapshot cannot be checked right now"],
	["en", "limited", "Viewing limit reached", "Wait before opening this snapshot"],
	["en", "failed", "Snapshot unavailable", "Could not display the snapshot"],
] as const)(
	"the %s screen %s has one title, its subtitle and a retry",
	(locale, kind, title, heading) => {
		const html = render(locale, <SnapshotFailurePage kind={kind} />);
		expect(html.match(/<h1/g)).toHaveLength(1);
		expect(html).toContain(`>${title}</h1>`);
		expect(html).toContain(`<title>${title} · atelier</title>`);
		expect(html).toContain(heading);
		expect(html).toMatch(/<button type="button"/);
	},
);

test("a failure to load says the link is unchanged and shows no detail of the service", () => {
	const html = render("en", <SnapshotFailurePage kind="failed" />);
	expect(html).toContain("The link is unchanged: try again in a moment.");
});

test("a snapshot shows its banner instead of the date line, with the expiry", () => {
	const html = render(
		"en",
		<ResultPage analysis={analysisOf("o/r")} homeLink={homeLink} snapshot={snapshot} />,
	);
	expect(html).toContain("<title>o/r, snapshot · atelier</title>");
	expect(html).toContain(">Snapshot</h2>");
	expect(html).toMatch(
		/Analyzed on Dec 5, 2026 at [^.]+\. This result is frozen: the repository may have changed since\. Anyone with this link can view it\. Available until Mar 10, 2027\./,
	);
	// The line of a result is replaced, not repeated.
	expect(html.match(/Analyzed on/g)).toHaveLength(1);
	expect(html).toContain('<a href="/analyze">now</a>');
	expect(html).toContain(">home</a>");
});

test("a result has no banner", () => {
	const html = render("en", <ResultPage analysis={analysisOf("o/r")} homeLink={homeLink} />);
	expect(html).not.toContain("Snapshot");
	expect(html).toMatch(/<p>Analyzed on/);
});

test("a partial snapshot never says when to analyze again, a partial result does", () => {
	const { summary } = analysisOf("o/r");
	const cut: Analysis = analysisOf("o/r", {
		truncated: true,
		truncationCauses: ["quota_exhausted"],
		quotaResetAt: "2026-12-05T15:30:20Z",
		summary: { ...summary, missing: 2 },
	});
	const asSnapshot = render(
		"fr",
		<ResultPage analysis={cut} homeLink={homeLink} snapshot={snapshot} />,
	);
	expect(asSnapshot).toContain("<title>o/r, instantané partiel · atelier</title>");
	expect(asSnapshot).toContain("Résultat partiel");
	expect(asSnapshot).toContain("Quota GitHub atteint");
	expect(asSnapshot).not.toContain("Nouvelle analyse possible");
	const asResult = render("fr", <ResultPage analysis={cut} homeLink={homeLink} />);
	expect(asResult).toContain("Nouvelle analyse possible après");
});

test("the removal contact comes last, after the views", () => {
	const html = render(
		"fr",
		<ResultPage
			analysis={analysisOf("o/r")}
			homeLink={homeLink}
			snapshot={{ ...snapshot, removal: <p data-removal>contact</p> }}
		/>,
	);
	expect(html.indexOf("data-removal")).toBeGreaterThan(html.lastIndexOf('role="tabpanel"'));
	expect(
		render(
			"fr",
			<ResultPage analysis={analysisOf("o/r")} homeLink={homeLink} snapshot={snapshot} />,
		),
	).not.toContain("data-removal");
});

test.each([
	[
		"fr",
		"Demander le retrait : removal@example.test",
		"Demande%20de%20retrait%20d%27un%20instantan%C3%A9",
	],
	["en", "Request removal: removal@example.test", "Snapshot%20removal%20request"],
] as const)(
	"the contact is a mailto link with the address in its text, in %s",
	(locale, text, subject) => {
		const address = "https://atelier.example/s/0123456789abcdef0123456789abcdef";
		const html = render(locale, <RemovalContact email="removal@example.test" address={address} />);
		expect(html).toContain(`>${text}</a>`);
		expect(html).toContain(
			`href="mailto:removal@example.test?subject=${subject}&body=https%3A%2F%2Fatelier.example%2Fs%2F0123456789abcdef0123456789abcdef"`,
		);
	},
);

test("the snapshot written by the back is displayed with its nodes, in both languages", () => {
	const { graph, expiresAt } = readFromFixture();
	for (const locale of ["fr", "en"] as const) {
		const html = render(
			locale,
			<ResultPage
				analysis={graph as Analysis}
				homeLink={homeLink}
				initialView="list"
				snapshot={{ expiresAt, analyzeNow: null }}
			/>,
		);
		expect(html).toContain("example-org/example-repo");
		expect(html).toContain("CI.github/workflows/ci.yml");
		expect(html).toContain("example-org/shared/action.yml@v1");
	}
});
