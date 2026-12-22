/** The scenarios of the limitations hand-off (docs/design/49-limitations.md), on made up data. */
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";

import type { Analysis, AnalysisNode } from "../analysis/contract.ts";
import { isPartial } from "../analysis/contract.ts";
import { indexAnalysis } from "../analysis/dependency-tree.ts";
import { analysisOf, limitedAnalysisOf } from "../analysis/fixtures.ts";
import { AnalysisResponse } from "../api/schemas.gen.ts";
import { cardClass } from "../graph/node-card.tsx";
import { nodeText } from "../graph/node-text.ts";
import { Announcer } from "../i18n/announcer.tsx";
import { I18nProvider } from "../i18n/context.tsx";
import { en, type Messages } from "../i18n/en.ts";
import { fr } from "../i18n/fr.ts";
import type { Locale } from "../i18n/locale.ts";
import { DependencyList } from "./dependency-list.tsx";
import { NodeDetail, selectionAnnouncement } from "./node-detail.tsx";
import { partialContent, PartialWarning } from "./partial-warning.tsx";

const markup = (locale: Locale, node: ReactNode) =>
	renderToStaticMarkup(
		<I18nProvider detected={locale}>
			<Announcer>{node}</Announcer>
		</I18nProvider>,
	).replaceAll("&#x27;", "'");

const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

const analysis = limitedAnalysisOf("o/r");
const index = indexAnalysis(analysis);
const nodeOf = (id: string) => analysis.nodes.find((node) => node.id === id)!;
const dictionaries: Record<Locale, Messages> = { en, fr };

const detail = (node: AnalysisNode, locale: Locale, of: Analysis = analysis) =>
	text(
		markup(
			locale,
			<NodeDetail
				id="detail"
				node={node}
				repo="o/r"
				index={indexAnalysis(of)}
				linksOmitted={false}
			/>,
		),
	);

test("the made up answer matches the shape the front accepts", () => {
	expect(AnalysisResponse.safeParse(analysis).success).toBe(true);
	const wrong = { ...analysis, nodes: [{ ...analysis.nodes[0], omittedEdges: "2" }] };
	expect(AnalysisResponse.safeParse(wrong).success).toBe(false);
});

/** Node, short status and cause, in French then in English. */
const SITUATIONS = [
	[
		"private",
		"Dépôt inaccessible",
		"dépôt inaccessible (inexistant ou privé)",
		"Repository not accessible",
		"repository not accessible (it does not exist or is private)",
	],
	[
		"version",
		"Version introuvable",
		"version introuvable dans le dépôt",
		"Version not found",
		"version not found in the repository",
	],
	[
		"file",
		"Fichier introuvable",
		"fichier introuvable dans le dépôt",
		"File not found",
		"file not found in the repository",
	],
	[
		"denied",
		"Accès refusé par GitHub",
		"accès refusé par GitHub",
		"Access denied by GitHub",
		"access denied by GitHub",
	],
	["binary", "Illisible", "fichier illisible", "Unreadable", "the file could not be read"],
	["yaml", "Illisible", "YAML invalide", "Unreadable", "invalid YAML"],
	["large", "Illisible", "fichier trop volumineux", "Unreadable", "the file is too large"],
	[
		"reference",
		"Référence non reconnue",
		"référence non reconnue",
		"Unrecognized reference",
		"unrecognized reference",
	],
	[
		"quota",
		"Non analysé : quota GitHub",
		"quota GitHub atteint",
		"Not analyzed: GitHub quota",
		"GitHub quota reached",
	],
	[
		"depth",
		"Non analysé : profondeur maximale",
		"profondeur maximale atteinte",
		"Not analyzed: maximum depth",
		"maximum depth reached",
	],
	[
		"requests",
		"Non analysé : nombre maximal de requêtes",
		"nombre maximal de requêtes atteint",
		"Not analyzed: maximum number of requests",
		"maximum number of requests reached",
	],
	[
		"time",
		"Non analysé : durée maximale",
		"durée maximale dépassée",
		"Not analyzed: time limit",
		"time limit exceeded",
	],
	["novel", "Non analysé", "cause inconnue", "Not analyzed", "unknown reason"],
] as const;

describe.each(SITUATIONS)("the node %s", (id, frStatus, frCause, enStatus, enCause) => {
	test.each([
		["fr", frStatus, frCause, `Non analysé : ${frCause}.`, `non analysé : ${frCause}`],
		["en", enStatus, enCause, `Not analyzed: ${enCause}.`, `not analyzed: ${enCause}`],
	] as const)("is told in %s", (locale, status, cause, sentence, state) => {
		const t = dictionaries[locale];
		const node = nodeOf(id);
		const card = nodeText(t, node, "o/r", index);
		expect(card.status).toBe(status);
		expect(card.mark).toBe("missing");
		expect(card.label.endsWith(state)).toBe(true);
		expect(card.label).toContain(cause);
		expect(selectionAnnouncement(t, node, "o/r")).toContain(`, ${state}.`);
		const read = detail(node, locale);
		expect(read).toContain(sentence);
		expect(read).toContain(`${t.calls} ${t.unknownRelation}`);
		const list = markup(
			locale,
			<DependencyList analysis={analysisOf("o/r", { nodes: [node], edges: [] })} />,
		);
		expect(text(list)).toContain(status);
		expect(list).toContain('data-mark="missing"');
		// No code of the API is ever written.
		expect(`${read} ${text(list)} ${card.label}`).not.toContain(node.reason);
	});
});

test("says private or inexistent for an inaccessible repository only", () => {
	const others = limitedAnalysisOf("o/r", {
		nodes: analysis.nodes.filter((node) => node.id !== "private"),
		edges: analysis.edges.filter((edge) => edge.to !== "private"),
	});
	const read = text(
		markup(
			"fr",
			<>
				<PartialWarning analysis={others} />
				<DependencyList analysis={others} />
			</>,
		),
	);
	const cards = others.nodes.map((node) => nodeText(fr, node, "o/r", indexAnalysis(others)).label);
	const details = others.nodes.map((node) => detail(node, "fr", others));
	expect([read, ...cards, ...details].join(" ")).not.toMatch(/inexistant|privé/);
});

const warning = (locale: Locale, values: Partial<Analysis>) =>
	partialContent(dictionaries[locale], locale, analysisOf("o/r", values)).lines;

const nodes = (reason: string, count: number): AnalysisNode[] =>
	Array.from({ length: count }, (_, i) => ({
		id: `${reason}-${i}`,
		kind: "action",
		name: "made-up",
		entrypoint: false,
		status: "failed",
		reason,
	}));

describe("the lines of the warning", () => {
	test("one per limitation, in the order of the hand-off, with the nodes counted", () => {
		expect(partialContent(fr, "fr", analysis).lines).toEqual([
			"Quota GitHub atteint : 1 nœud",
			"Profondeur maximale atteinte : 1 nœud",
			"Nombre maximal de requêtes atteint : 1 nœud",
			"Durée maximale dépassée : 1 nœud",
			"Nombre maximal de nœuds atteint",
			"Nombre maximal de liens atteint",
			"Autre limite d'analyse atteinte",
			"Dépôt inaccessible (inexistant ou privé) : 1 nœud",
			"Version introuvable dans le dépôt : 1 nœud",
			"Fichier introuvable dans le dépôt : 1 nœud",
			"Accès refusé par GitHub : 1 nœud",
			"Fichier illisible : 1 nœud",
			// The entry point too.
			"YAML invalide : 2 nœuds",
			"Fichier trop volumineux : 1 nœud",
			"Référence non reconnue : 1 nœud",
			"Cause inconnue : 1 nœud",
			"Dépendances omises : 2 nœuds",
			"Omis, sans nœud : 3 éléments",
		]);
		expect(partialContent(en, "en", analysis).lines).toEqual([
			"GitHub quota reached: 1 node",
			"Maximum depth reached: 1 node",
			"Maximum number of requests reached: 1 node",
			"Time limit exceeded: 1 node",
			"Maximum number of nodes reached",
			"Maximum number of links reached",
			"Another analysis limit reached",
			"Repository not accessible (it does not exist or is private): 1 node",
			"Version not found in the repository: 1 node",
			"File not found in the repository: 1 node",
			"Access denied by GitHub: 1 node",
			"The file could not be read: 1 node",
			"Invalid YAML: 2 nodes",
			"The file is too large: 1 node",
			"Unrecognized reference: 1 node",
			"Unknown reason: 1 node",
			"Dependencies omitted: 2 nodes",
			"Left out, with no node: 3 items",
		]);
	});

	test("a bound without a node is named alone, whatever it is", () => {
		expect(
			warning("en", {
				truncationCauses: ["entrypoint_limit", "quota_exhausted", "new_a", "new_b"],
			}),
		).toEqual([
			"GitHub quota reached",
			"Maximum number of workflows reached",
			"Another analysis limit reached",
		]);
	});

	test("a cause of a node is named without its bound", () => {
		expect(warning("en", { nodes: nodes("timeout", 2) })).toEqual(["Time limit exceeded: 2 nodes"]);
		expect(warning("fr", { nodes: [...nodes("new_a", 1), ...nodes("new_b", 1)] })).toEqual([
			"Cause inconnue : 2 nœuds",
		]);
	});

	test("counts the nodes, never the capped issues", () => {
		const capped = { nodes: nodes("file_not_found", 150), issues: [{ code: "file_not_found" }] };
		expect(warning("en", capped)).toEqual(["File not found in the repository: 150 nodes"]);
	});

	test.each([
		[1, 0, "Left out, with no node: 1 item", "Omis, sans nœud : 1 élément"],
		[0, 2, "Left out, with no node: 2 items", "Omis, sans nœud : 2 éléments"],
		[
			3,
			1000,
			"Left out, with no node: at least 1,003 items",
			"Omis, sans nœud : au moins 1 003 éléments",
		],
		// The cap is on the dependencies, not on the total.
		[1000, 5, "Left out, with no node: 1,005 items", "Omis, sans nœud : 1 005 éléments"],
	] as const)(
		"what has no node: %i workflows and %i dependencies",
		(entrypoints, dependencies, english, french) => {
			const summary = {
				...analysisOf("o/r").summary,
				omitted: { entrypoints, dependencies, edges: 0 },
			};
			expect(warning("en", { summary })).toEqual([english]);
			// French groups thousands with a narrow no-break space.
			expect(warning("fr", { summary })[0]!.replace(/\s/g, " ")).toBe(french);
		},
	);

	test("is a real list, between the count and the time to try again", () => {
		const html = markup("en", <PartialWarning analysis={analysis} />);
		expect(html).toMatch(/<h2[^>]*>Partial result<\/h2><p>17 items[^<]*<\/p><ul[^>]*><li>/);
		expect(html).toMatch(/<\/li><\/ul><p>You can run a new analysis after [^<]+<\/p>/);
		expect(html).not.toContain("aria-live");
		expect(html).not.toContain("<details");
	});
});

describe("omitted dependencies", () => {
	test.each([
		["fr", "Dépendances omises", "analysé, dépendances omises"],
		["en", "Dependencies omitted", "analyzed, dependencies omitted"],
	] as const)("mark the node in %s", (locale, status, state) => {
		const t = dictionaries[locale];
		const card = nodeText(t, nodeOf("partial"), "o/r", index);
		expect(card).toMatchObject({ status, mark: "omitted" });
		expect(card.label.endsWith(state)).toBe(true);
		expect(selectionAnnouncement(t, nodeOf("partial"), "o/r")).toContain(`, ${state}.`);
	});

	test("say so in the detail, where an empty list is none shown", () => {
		const none = detail(nodeOf("partial"), "fr");
		expect(none).toContain("Analysé.");
		expect(none).toContain("Appelle : aucun affiché Certaines dépendances de ce nœud sont omises");
		const some = detail(nodeOf("ci"), "en");
		expect(some).not.toContain("none shown");
		expect(some).toContain(
			"Some dependencies of this node are omitted: an analysis limit was reached.",
		);
	});

	test("count the dependencies shown, and none for an entry point that was not read", () => {
		const list = text(markup("fr", <DependencyList analysis={analysis} />));
		expect(list).toContain(
			".github/workflows/ci.yml 15 dépendances directes affichées Dépendances omises",
		);
		expect(list).toContain("Nightly .github/workflows/nightly.yml Illisible");
		expect(list).not.toContain("0 dépendance directe");
	});

	test("leave the other nodes unmarked", () => {
		const plain = analysisOf("o/r");
		for (const node of plain.nodes) {
			const card = nodeText(en, node, "o/r", indexAnalysis(plain));
			expect(card.status).toBeUndefined();
			expect(card.mark).toBeUndefined();
		}
		expect(markup("en", <DependencyList analysis={plain} />)).not.toContain("data-mark");
	});
});

test("an entry point that was not read keeps its thickness with a dashed line", () => {
	expect(cardClass(nodeOf("nightly"))).toContain("border-3 border-dashed border-warning");
	expect(cardClass(nodeOf("ci"))).toContain("border-3 border-primary");
	expect(cardClass(nodeOf("quota"))).toContain("border-2 border-dashed border-warning");
});

test("a container image stays neutral and does not make a result partial", () => {
	const alone = analysisOf("o/r", {
		nodes: [analysis.nodes.find((node) => node.id === "image")!],
		edges: [],
	});
	expect(isPartial(alone)).toBe(false);
	expect(partialContent(en, "en", alone).lines).toEqual([]);
	expect(nodeText(en, alone.nodes[0]!, "o/r", indexAnalysis(alone)).mark).toBeUndefined();
	expect(markup("en", <DependencyList analysis={alone} />)).not.toContain("data-mark");
	expect(detail(alone.nodes[0]!, "en", alone)).toContain("Calls: none");
});

test("the button of a dependency is described by its line of facts", () => {
	const html = markup("en", <DependencyList analysis={analysis} />);
	const [, id] = /data-row="ci\/quota"[^>]*aria-describedby="([^"]+)"/.exec(html)!;
	const facts = html.slice(html.indexOf(`<p id="${id}"`));
	expect(text(facts.slice(0, facts.indexOf("</p>")))).toContain(
		"Action · external repository Not analyzed: GitHub quota",
	);
});
