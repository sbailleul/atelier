import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { analysisOf } from "../analysis/fixtures.ts";
import type { CreateLink } from "../analysis/share.ts";
import { Announcer } from "../i18n/announcer";
import { I18nProvider } from "../i18n/context";
import type { Locale } from "../i18n/locale";
import { ResultPage } from "./result-page.tsx";
import { type CopyState, type Phase, ShareLinkView, ShareToggle } from "./share-link.tsx";

const render = (locale: Locale, node: ReactNode) =>
	renderToStaticMarkup(
		<I18nProvider detected={locale}>
			<Announcer>{node}</Announcer>
		</I18nProvider>,
	)
		.replaceAll("&#x27;", "'")
		.replaceAll("&amp;", "&")
		.replace(/<\/?span[^>]*>/g, "");

const view = (
	locale: Locale,
	phase: Phase,
	{ partial = false, copy = "none" }: { partial?: boolean; copy?: CopyState } = {},
) =>
	render(
		locale,
		<ShareLinkView id="panel" hidden={false} partial={partial} phase={phase} copy={copy} />,
	);

const received = new Date(2026, 11, 5, 14, 0).getTime();
const ready: Phase = {
	kind: "ready",
	url: "https://chara.example.test/s/0123456789abcdef0123456789abcdef",
	expiresAt: "2027-03-10T14:00:00Z",
};

test("the toggle is a button that says what it unfolds, folded by default", () => {
	const html = render("fr", <ShareToggle open={false} controls="panel" onToggle={() => {}} />);
	expect(html).toMatch(/<button type="button" aria-expanded="false" aria-controls="panel"/);
	expect(html).toContain(">Partager<");
	expect(html).toContain('aria-hidden="true"');
	expect(render("en", <ShareToggle open controls="panel" onToggle={() => {}} />)).toContain(
		'aria-expanded="true"',
	);
});

test("idle: the conditions come before the button, in both languages", () => {
	const fr = view("fr", { kind: "idle" });
	expect(fr).toContain(
		"Toute personne qui a le lien pourra voir ce résultat, sans compte, pendant 90 jours et tant que les dépôts lus restent publics. Vous ne pourrez pas le supprimer.",
	);
	expect(fr.indexOf("Vous ne pourrez pas")).toBeLessThan(fr.indexOf("Créer le lien"));
	expect(fr).toContain('aria-disabled="false"');
	expect(fr).not.toContain("partiel");
	const en = view("en", { kind: "idle" });
	expect(en).toContain("for 90 days and as long as the repositories read remain public.");
	expect(en).toContain(">Create link<");
});

test("a partial result adds its sentence after the conditions", () => {
	expect(view("fr", { kind: "idle" }, { partial: true })).toContain(
		"Vous ne pourrez pas le supprimer. Le lien montrera ce résultat partiel tel quel.",
	);
	expect(view("en", { kind: "idle" }, { partial: true })).toContain(
		"You will not be able to delete it. The link will show this partial result as it is.",
	);
});

test("creating: the same button, aria-disabled and not disabled, with the conditions", () => {
	const html = view("fr", { kind: "creating" });
	expect(html).toMatch(/<button[^>]*aria-disabled="true"[^>]*>Création du lien…<\/button>/);
	expect(html).not.toMatch(/<button[^>]*\sdisabled/);
	expect(html).toContain("Vous ne pourrez pas le supprimer.");
});

test("ready: a labelled read-only field described by the reminder, copy and open", () => {
	const html = view("fr", ready);
	const field = /<label for="([^"]+)"[^>]*>Lien de partage<\/label>/.exec(html)![1];
	expect(html).toMatch(new RegExp(`<input[^>]*id="${field}"[^>]*type="text"[^>]*readOnly`));
	expect(html).toContain(`value="${ready.url}"`);
	const reminder = /aria-describedby="([^"]+)"/.exec(html)![1];
	expect(html).toMatch(
		new RegExp(
			`<p id="${reminder}">Visible par toute personne qui a ce lien\\. Disponible jusqu'au 10 mars 2027, tant que les dépôts lus restent publics\\.</p>`,
		),
	);
	expect(html).toContain(">Copier le lien</button>");
	expect(html).toMatch(
		new RegExp(
			`<a href="${ready.url}" target="_blank" rel="noreferrer"[^>]*>Ouvrir l'instantané \\(nouvel onglet\\)</a>`,
		),
	);
	// No title, no creation button, no conditions.
	expect(html).not.toContain("<h2");
	expect(html).not.toContain("Créer le lien");
	expect(html).not.toContain("Vous ne pourrez pas");
});

test.each([
	["fr", "copied", "Lien copié."],
	["fr", "failed", "Copie impossible. Le lien est sélectionné : copiez-le à la main."],
	["en", "copied", "Link copied."],
	["en", "failed", "Could not copy. The link is selected: copy it manually."],
] as const)(
	"ready, %s, copy %s: the message under the button, which keeps its label",
	(locale, copy, text) => {
		const html = view(locale, ready, { copy });
		expect(html).toContain(text);
		expect(html).toContain(locale === "fr" ? ">Copier le lien</button>" : ">Copy link</button>");
		expect(view(locale, ready)).not.toContain(text);
	},
);

test("copied: the sentence in the success tone, with a tick hidden from assistive technology", () => {
	const html = view("en", ready, { copy: "copied" });
	const line = /<p class="[^"]*text-success[^"]*">(.*?)<\/p>/.exec(html)![1];
	expect(line).toMatch(/^<svg aria-hidden="true"[^>]*>.*<\/svg>Link copied\.$/);
	// The tick is the circle and the check mark of the `success` tone.
	expect(line).toContain("<circle");
	expect(line).toContain("M6 10.5l3 3 5-6");
});

test("a copy that failed goes through an error alert: text and shape, never colour alone", () => {
	const html = view("en", ready, { copy: "failed" });
	expect(html).toMatch(/<h2[^>]*>Could not copy\. The link is selected: copy it manually\.<\/h2>/);
	expect(html).toContain("border-destructive");
	expect(html).toContain('aria-hidden="true"');
	expect(html).not.toContain("text-success");
});

test.each([
	[
		"fr",
		"error",
		undefined,
		"Le lien n'a pas été créé",
		"Réessayez dans quelques instants. Le résultat reste affiché.",
		"Réessayer",
	],
	[
		"fr",
		"limited",
		360,
		"Limite de liens atteinte",
		"Vous pourrez créer un lien après 14:06 (heure locale).",
		"Réessayer",
	],
	["fr", "limited", undefined, "Limite de liens atteinte", "Réessayez plus tard.", "Réessayer"],
	[
		"fr",
		"full",
		undefined,
		"Aucun nouveau lien pour le moment",
		"Le service n'a plus de place pour de nouveaux liens. Les liens existants fonctionnent toujours.",
		"Réessayer",
	],
	[
		"fr",
		"stale",
		undefined,
		"Ce résultat ne peut plus être partagé",
		"Le service ne le garde qu'un temps limité. Relancez l'analyse, puis créez le lien : le résultat peut différer, et la relance compte dans la limite d'analyses.",
		"Relancer l'analyse",
	],
	[
		"en",
		"error",
		undefined,
		"The link was not created",
		"Try again in a moment. The result is still displayed.",
		"Try again",
	],
	[
		"en",
		"limited",
		360,
		"Link limit reached",
		"You can create a link after 2:06 PM (local time).",
		"Try again",
	],
	[
		"en",
		"full",
		undefined,
		"No new links for now",
		"The service has no room for new links. Existing links still work.",
		"Try again",
	],
	[
		"en",
		"stale",
		undefined,
		"This result can no longer be shared",
		"The service only keeps it for a limited time. Run the analysis again, then create the link: the result may differ, and the new run counts toward the analysis limit.",
		"Run analysis again",
	],
] as const)(
	"%s, failure %s (retryAfter %s): title, message and action",
	(locale, failure, retryAfter, title, message, action) => {
		const html = view(locale, { kind: "failed", failure, retryAfter, receivedAt: received });
		expect(html).toContain(`>${title}</h2>`);
		expect(html).toContain(`<p>${message}</p>`);
		expect(html).toContain(`>${action}</button>`);
		// One button, always the same slot.
		expect(html.match(/<button/g)).toHaveLength(1);
		// The conditions precede the button, except when the result can no longer be shared.
		expect(html.includes("90")).toBe(failure !== "stale");
	},
);

test("a limit that is not for today starts with the date", () => {
	const html = view("fr", {
		kind: "failed",
		failure: "limited",
		retryAfter: 90_000,
		receivedAt: received,
	});
	expect(html).toMatch(/après 6 déc\. 2026.* 15:00 \(heure locale\)/);
});

test("the panel folded is still in the page, hidden, with its identifier", () => {
	const html = render(
		"fr",
		<ShareLinkView id="panel" hidden partial={false} phase={ready} copy="none" />,
	);
	expect(html).toMatch(/<div id="panel" hidden=""/);
	expect(html).toContain(ready.url);
});

const noCreation: CreateLink = () => Promise.reject(new Error("not called while rendering"));
const share = { create: noCreation, onRerun: () => {} };
const homeLink = <a href="/">home</a>;

test("a result shows the button only when the analysis carries an analysisId", () => {
	const id = "0f3a9c1e5b7d42688a0c4e2f9b1d6a37";
	const shared = render(
		"fr",
		<ResultPage
			analysis={analysisOf("o/r", { analysisId: id })}
			homeLink={homeLink}
			share={share}
		/>,
	);
	expect(shared).toContain('aria-expanded="false"');
	expect(shared).toContain(">Partager<");
	// Folded: the panel is there, hidden, before the views.
	expect(shared).toMatch(/<div id="[^"]+" hidden="" class="[^"]*" data-share-state="idle"/);
	expect(shared.indexOf(">home<")).toBeLessThan(shared.indexOf(">Partager<"));
	// The identifier of the analysis is not in the page: the link is only asked for.
	expect(shared).not.toContain(id);

	const without = render(
		"fr",
		<ResultPage analysis={analysisOf("o/r")} homeLink={homeLink} share={share} />,
	);
	expect(without).not.toContain("Partager");
	expect(without).not.toContain("data-share-state");
	expect(without).toContain(">home<");
});

test("a snapshot never shows the button, even with an analysisId", () => {
	const html = render(
		"fr",
		<ResultPage
			analysis={analysisOf("o/r", { analysisId: "0f3a9c1e5b7d42688a0c4e2f9b1d6a37" })}
			homeLink={homeLink}
			share={share}
			snapshot={{ expiresAt: "2027-03-10T14:00:00Z", analyzeNow: <a href="/analyze">now</a> }}
		/>,
	);
	expect(html).not.toContain("Partager");
});

test("without a way to share, no button either", () => {
	const html = render(
		"fr",
		<ResultPage
			analysis={analysisOf("o/r", { analysisId: "0f3a9c1e5b7d42688a0c4e2f9b1d6a37" })}
			homeLink={homeLink}
		/>,
	);
	expect(html).not.toContain("Partager");
});
