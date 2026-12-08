import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";

import { indexAnalysis } from "../analysis/dependency-tree.ts";
import { analysisOf, listedAnalysisOf } from "../analysis/fixtures.ts";
import { Announcer } from "../i18n/announcer.tsx";
import { I18nProvider } from "../i18n/context.tsx";
import { en } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import type { Locale } from "../i18n/locale.ts";
import { DependencyList } from "./dependency-list.tsx";
import { NodeDetail, selectionAnnouncement } from "./node-detail.tsx";
import { partialSentences } from "./partial-warning.tsx";

const markup = (locale: Locale, node: ReactNode) =>
	renderToStaticMarkup(
		<I18nProvider detected={locale}>
			<Announcer>{node}</Announcer>
		</I18nProvider>,
	).replaceAll("&#x27;", "'");

const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

const analysis = listedAnalysisOf("o/r");

test("lists one open group per workflow, with the nested dependencies and their facts", () => {
	const html = markup("en", <DependencyList analysis={analysis} />);
	expect(html.match(/<details open=""/g)).toHaveLength(2);
	expect(html).not.toContain('role="tree"');
	const read = text(html);
	expect(read).toContain("Continuous integration .github/workflows/ci.yml 2 direct dependencies");
	expect(read).toContain("./.github/actions/setup Local action");
	expect(read).toContain("example-org/shared/cache@v1 Action · external repository");
	expect(read).toContain("Cycle: already shown above");
	expect(read).toContain("Container image Content not analyzed: container image");
	expect(read).toContain("Unknown type Unrecognized reference");
	expect(read).toContain("Other · external repository Not analyzed");
	expect(read).not.toContain("Dependencies without a displayed link");
	// Closed until asked.
	expect(html).not.toContain('aria-expanded="true"');
	expect(html).not.toContain("github.com");
});

test("shows what no link leads to under its own title", () => {
	const html = markup("fr", <DependencyList analysis={analysisOf("o/r", { edges: [] })} />);
	expect(text(html)).toContain("Dépendances sans lien affiché");
	expect(text(html)).toContain("actions/checkout");
});

const nodeOf = (id: string) => analysis.nodes.find((node) => node.id === id)!;

const detail = (id: string, linksOmitted = false, locale: Locale = "en") =>
	markup(
		locale,
		<NodeDetail
			id="detail"
			node={nodeOf(id)}
			repo="o/r"
			index={indexAnalysis(analysis)}
			linksOmitted={linksOmitted}
		/>,
	);

describe("the detail of a node", () => {
	test("gives its type, place, state, relations and page", () => {
		const html = detail("cache");
		const read = text(html);
		expect(read).toContain("Action · external repository example-org/shared/cache");
		expect(read).toContain("Requested version: v1 Analyzed. Part of a cycle");
		expect(read).toContain(
			"Called by: ./.github/actions/setup example-org/shared/.github/workflows/build.yml@v1",
		);
		expect(read).toContain("Calls: ./.github/actions/setup");
		expect(read).not.toContain("Some links may be missing.");
		expect(html).toContain(
			'<a href="https://github.com/example-org/shared/tree/v1/cache" target="_blank" rel="noopener noreferrer"',
		);
		expect(read).toContain("Open on GitHub (new tab)");
	});

	test("says that links were assumed or omitted", () => {
		const read = text(detail("setup", true, "fr"));
		expect(read).toContain("Appelé par : Continuous integration (supposé) Release (supposé)");
		expect(read).toContain("D'autres liens peuvent manquer.");
	});

	test("writes the cause in full and refuses an unexpected address", () => {
		const html = detail("gone");
		expect(text(html)).toContain(
			"Not analyzed: not found (the repository does not exist or is private).",
		);
		expect(text(html)).toContain("Calls: none");
		expect(html).not.toContain("<a ");
		expect(html).not.toContain("javascript:");
	});

	test("announces the selection with its state", () => {
		expect(selectionAnnouncement(en, nodeOf("ci"), "o/r")).toBe(
			"Continuous integration selected, analyzed.",
		);
		expect(selectionAnnouncement(fr, nodeOf("deep"), "o/r")).toBe(
			"example-org/shared/deep@v1 sélectionné, non analysé : profondeur maximale atteinte.",
		);
		expect(selectionAnnouncement(en, nodeOf("next"), "o/r")).toContain("unknown reason");
	});
});

const of = (causes: string[], missing: number, quotaResetAt?: string, locale: Locale = "en") =>
	partialSentences(
		locale === "en" ? en : fr,
		locale,
		analysisOf("o/r", {
			truncated: causes.length > 0,
			truncationCauses: causes,
			quotaResetAt,
			generatedAt: new Date(2026, 11, 5, 14, 0).toISOString(),
			summary: { ...analysis.summary, missing },
		}),
	);

describe("the sentences of a partial result", () => {
	const at = new Date(2026, 11, 5, 15, 30, 20).toISOString();

	test("references that failed, without truncation", () => {
		expect(of([], 1)).toEqual([
			"1 item could not be analyzed. If it has a node, it is marked in the graph and in the list.",
		]);
		expect(of([], 2, undefined, "fr")).toEqual([
			"2 éléments n'ont pas pu être analysés. Ceux qui ont un nœud sont signalés dans le graphe et la liste.",
		]);
	});

	test("the quota, with the time rounded up to the minute", () => {
		expect(of(["quota_exhausted"], 2, at, "fr")).toEqual([
			"Le quota GitHub a été atteint pendant l'analyse.",
			"2 éléments n'ont pas été analysés et d'autres peuvent manquer.",
			"Nouvelle analyse possible après 15:31.",
		]);
	});

	test("the date comes with the time on another day", () => {
		const tomorrow = new Date(2026, 11, 6, 0, 10).toISOString();
		expect(of(["quota_exhausted"], 0, tomorrow).at(-1)).toContain("Dec 6, 2026");
	});

	test("another bound, even an unknown one, never says nor dates the quota", () => {
		expect(of(["brand_new_limit"], 0, at)).toEqual([
			"An analysis limit was reached.",
			"Some references may be missing.",
		]);
	});

	test("both causes, in the order of the hand-off", () => {
		expect(of(["timeout", "quota_exhausted"], 1, at).slice(0, 3)).toEqual([
			"The GitHub quota was reached during the analysis.",
			"An analysis limit was reached.",
			"1 item was not analyzed and others may be missing.",
		]);
	});
});
