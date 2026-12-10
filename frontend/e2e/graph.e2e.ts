/** The graph of a result, on the production build and a fake back. */
import { expect, type Page, test } from "@playwright/test";

import { layeredGraph, smallGraph } from "../src/graph/synthetic-graph.ts";
import {
	announcement,
	expectBackCalls,
	field,
	heading,
	repoFor,
	urlOf,
} from "./analysis-helpers.ts";
import {
	chooseLanguage,
	focusedId,
	graphNode,
	graphNodes,
	mountedIds,
	openGraph,
	openHydrated,
	tab,
	viewport,
	watchConsole,
} from "./helpers.ts";

test.use({ locale: "fr-FR" });

const small = smallGraph();
const ids = small.nodes.map((node) => node.id);

const graph = (page: Page) => page.getByRole("group", { name: /^Graphe des dépendances de / });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const detail = (page: Page, name: string) =>
	page.getByRole("group", { name: `Détail du nœud : ${name}`, exact: true });
const list = (page: Page) => page.getByRole("region", { name: "Workflows" });
const graphStatus = (page: Page) => page.locator("[data-graph-status]");

/** The engine and the drawing, as the browser asks for them. */
function watchGraphCode(page: Page) {
	const asked: string[] = [];
	page.on("request", (request) => {
		const file = /\/assets\/(elk-worker|graph-canvas)[^/]*$/.exec(request.url());
		if (file) asked.push(file[1]!);
	});
	return asked;
}

/** Every node holds its text in the height the layout was given, and none covers another. */
async function expectNoClipNorOverlap(page: Page) {
	const problems = await graphNodes(page).evaluateAll((buttons) => {
		const boxes = buttons.map((node) => node.getBoundingClientRect());
		const clipped = buttons.filter((node) => node.scrollHeight > node.clientHeight).length;
		let overlaps = 0;
		for (const [i, a] of boxes.entries()) {
			for (const b of boxes.slice(i + 1)) {
				if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) {
					overlaps++;
				}
			}
		}
		return { clipped, overlaps };
	});
	expect(problems).toEqual({ clipped: 0, overlaps: 0 });
}

/** Those of `wantedIds` whose node is entirely inside the frame, and where each one sits. */
function nodesInFrame(page: Page, wantedIds: string[]) {
	return graphNodes(page).evaluateAll((buttons, wanted) => {
		const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
		return buttons
			.filter((node) => wanted.includes((node as HTMLElement).dataset.nodeId!))
			.map((node) => node.getBoundingClientRect())
			.filter(
				(box) =>
					box.left >= pane.left &&
					box.right <= pane.right &&
					box.top >= pane.top &&
					box.bottom <= pane.bottom,
			)
			.map((box) => ({ x: box.left - pane.left, y: box.top - pane.top }));
	}, wantedIds);
}

test.describe("loading", () => {
	test("renders nothing of the graph on the server", async ({ request }) => {
		const html = await (await request.get(`/analyse?repo=${repoFor("small")}`)).text();
		expect(html).not.toMatch(/react-flow|elk-worker|graph-canvas/);
	});

	test("asks for the engine and the library only when a graph is shown", async ({ page }) => {
		const asked = watchGraphCode(page);
		await openHydrated(page, "/");
		expect(asked).toEqual([]);
		await openGraph(page, "small");
		expect(new Set(asked)).toEqual(new Set(["elk-worker", "graph-canvas"]));

		// The visitor picked the list: the next result opens on it and loads nothing of the graph.
		await tab(page, "Liste").click();
		await page.getByRole("link", { name: "Analyser un autre dépôt" }).click();
		asked.length = 0;
		await field(page).fill(urlOf(repoFor("small")));
		await field(page).press("Enter");
		await expect(tab(page, "Liste")).toHaveAttribute("aria-selected", "true");
		await expect(list(page)).toBeVisible();
		await expect(graphNodes(page)).toHaveCount(0);
		expect(asked).toEqual([]);
		await tab(page, "Graphe").click();
		await expect(graphNodes(page)).toHaveCount(ids.length);
	});

	test("shows the graph first, on a wide and on a narrow screen", async ({ page }) => {
		for (const width of [1280, 360]) {
			await page.setViewportSize({ width, height: 800 });
			await openGraph(page, "small");
			await expect(tab(page, "Graphe")).toHaveAttribute("aria-selected", "true");
			await expect(graph(page)).toBeVisible();
			await expect(list(page)).toHaveCount(0);
		}
	});
});

test.describe("content", () => {
	test("draws one button per node, in the order of `nodes`, and every link", async ({ page }) => {
		const messages = watchConsole(page);
		await openGraph(page, "small");
		expect(await mountedIds(page)).toEqual(ids);
		// Ids with `/`, `@` and `:`, some differing only by them.
		for (const id of ids) {
			await expect(page.locator(`.react-flow__node[data-id="${id}"] button`)).toHaveCount(1);
		}
		await expect(page.locator(".react-flow__edge")).toHaveCount(small.edges.length);
		for (const edge of await page.locator(".react-flow__edge").all()) {
			await expect(edge).toHaveAttribute("aria-hidden", "true");
		}
		await graphNodes(page).nth(3).click();
		expect(await mountedIds(page)).toEqual(ids);
		expect(messages).toEqual([]);
	});

	test("names the graph and every node, with status and cause", async ({ page }) => {
		const repo = await openGraph(page, "listed");
		await expect(graph(page)).toHaveAccessibleName(
			`Graphe des dépendances de ${repo} : 2 workflows, 9 dépendances uniques. La vue Liste présente le même contenu.`,
		);
		await expect(
			button(
				page,
				"Workflow Continuous integration, .github/workflows/ci.yml, point d'entrée, analysé",
			),
		).toContainText("Point d'entrée");
		const gone = button(
			page,
			"Action example-org/shared/gone, version v1, appelé par 1 nœud, non analysé : dépôt inaccessible (inexistant ou privé)",
		);
		await expect(gone).toContainText("Dépôt inaccessible");
		await expect(gone).toHaveCSS("border-style", "dashed");
		const image = button(
			page,
			"Image de conteneur docker://alpine:3, appelé par 1 nœud, contenu non analysé : image de conteneur",
		);
		await expect(image).toHaveCSS("border-style", "dotted");
		// The title written on a card is part of its name.
		await expect(
			page.getByRole("button", { name: /^Workflow réutilisable Shared build, example-org\// }),
		).toContainText("Shared build");
		await expect(
			page.getByRole("button", { name: /^Action locale Set up the tools, \.\/\.github\// }),
		).toContainText("Set up the tools");
		await expect(page.getByText(/^Légende :/)).toBeVisible();
		// The descriptions of the library, about editing, are emptied.
		await expect(page.locator("body")).not.toContainText("Press enter or space");
	});

	test("fits the texts in the nodes without overlap, in both languages", async ({ page }) => {
		const repo = await openGraph(page, "listed");
		await expectNoClipNorOverlap(page);
		await button(page, "Zoom +").click();
		const { zoom } = await viewport(page);
		await chooseLanguage(page, "English");
		await expect(page.getByRole("group", { name: /^Dependency graph of / })).toBeVisible();
		await expect(button(page, "Fit")).toBeVisible();
		await expect.poll(async () => (await viewport(page)).zoom).toBeCloseTo(zoom, 5);
		await expectNoClipNorOverlap(page);
		await expectBackCalls(page.request, repo, 1);
	});

	test("ranks the library CSS under ours", async ({ page }) => {
		await openGraph(page, "small");
		await expect(page.locator(".react-flow__pane")).toHaveCSS("touch-action", "pan-y");
		await expect(page.locator(".react-flow__node").first()).toHaveCSS("position", "absolute");
	});

	test("says that the graph marks what could not be analyzed", async ({ page }) => {
		await openGraph(page, "listed");
		await expect(page.getByRole("main")).toContainText(
			"Ceux qui ont un nœud sont signalés dans le graphe et la liste.",
		);
	});
});

test.describe("keyboard", () => {
	test("has one tab stop in the nodes, then the attribution, then the commands", async ({
		page,
	}) => {
		await openGraph(page, "small");
		await tab(page, "Graphe").focus();
		await page.keyboard.press("Tab");
		expect(await focusedId(page)).toBe(ids[0]);
		await page.keyboard.press("Tab");
		// The attribution of the library cannot be removed; its name cannot be translated.
		await expect(page.getByRole("link", { name: "React Flow attribution" })).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(button(page, "Zoom +")).toBeFocused();
		await page.keyboard.press("Shift+Tab");
		await page.keyboard.press("Shift+Tab");
		expect(await focusedId(page)).toBe(ids[0]);
		await expect(page.locator('button[data-node-id][tabindex="0"]')).toHaveCount(1);
	});

	test("moves with the arrows, Home and End, selects and closes", async ({ page }) => {
		await openGraph(page, "small");
		await graphNodes(page).first().focus();
		const press = async (key: string, expected: number) => {
			await page.keyboard.press(key);
			await expect.poll(() => focusedId(page)).toBe(ids[expected]);
		};
		await press("ArrowRight", 2);
		await press("ArrowDown", 3);
		await press("ArrowUp", 2);
		await press("ArrowLeft", 0);
		await press("End", ids.length - 1);
		await press("Home", 0);
		const first = graphNodes(page).first();
		await page.keyboard.press("Enter");
		await expect(first).toHaveAttribute("aria-pressed", "true");
		await expect(announcement(page)).toHaveText("ci.yml sélectionné, analysé.");
		await page.keyboard.press("Space");
		await expect(first).toHaveAttribute("aria-pressed", "false");
		await page.keyboard.press("Enter");
		await page.keyboard.press("Escape");
		await expect(first).toHaveAttribute("aria-pressed", "false");
		await expect(first).toBeFocused();
	});

	test("leaves nothing of the library's keyboard handling", async ({ page }) => {
		await openGraph(page, "small");
		await expect(page.locator(".react-flow__node[tabindex]")).toHaveCount(0);
		await expect(page.locator(".react-flow__edge[tabindex]")).toHaveCount(0);
		const positions = () =>
			page
				.locator(".react-flow__node")
				.evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).style.transform));
		const before = await positions();
		await graphNodes(page).first().click();
		// Library defaults: arrows move the selected node, Backspace deletes it.
		for (const key of ["Shift+ArrowDown", "ArrowDown", "Backspace", "Delete", "Meta+a"]) {
			await page.keyboard.press(key);
		}
		expect(await positions()).toEqual(before);
		await expect(graphNodes(page)).toHaveCount(ids.length);
	});

	test("keeps every node in the DOM and shows the focused one", async ({ page }) => {
		await openGraph(page, "large");
		const { nodes } = layeredGraph();
		await expect(graphNodes(page)).toHaveCount(nodes.length);
		await graphNodes(page).first().focus();
		await page.keyboard.press("End");
		const last = nodes.at(-1)!.id;
		await expect.poll(() => focusedId(page)).toBe(last);
		await expect(graphNode(page, last)).toBeInViewport({ ratio: 1 });
		for (let i = 0; i < 12; i++) await button(page, "Déplacer à droite").click();
		await expect(graphNodes(page)).toHaveCount(nodes.length);
		await expect(page.locator('button[data-node-id][tabindex="0"]')).toHaveCount(1);
	});
});

test.describe("zoom and framing", () => {
	test("stays between 0.4 and 2, with buttons and keys", async ({ page }) => {
		await openGraph(page, "small");
		for (let i = 0; i < 15; i++) await button(page, "Zoom −").click();
		await expect.poll(async () => (await viewport(page)).zoom).toBeCloseTo(0.4, 5);
		await graphNodes(page).first().focus();
		await page.keyboard.press("-");
		expect((await viewport(page)).zoom).toBeCloseTo(0.4, 5);
		// Trackpad pinch reaches the browser as a wheel event with Control.
		await page.locator(".react-flow__pane").hover();
		await page.keyboard.down("Control");
		await page.mouse.wheel(0, 2000);
		await page.keyboard.up("Control");
		expect((await viewport(page)).zoom).toBeCloseTo(0.4, 5);
		for (let i = 0; i < 15; i++) await button(page, "Zoom +").click();
		await expect.poll(async () => (await viewport(page)).zoom).toBeCloseTo(2, 5);
		await graphNodes(page).first().focus();
		await page.keyboard.press("0");
		await expect.poll(async () => (await viewport(page)).zoom).toBeLessThanOrEqual(1);
	});

	test("moves the view with the four arrows, without any drag", async ({ page }) => {
		await openGraph(page, "small");
		const start = await viewport(page);
		for (const [name, dx, dy] of [
			["Déplacer à gauche", 120, 0],
			["Déplacer à droite", -120, 0],
			["Déplacer vers le haut", 0, 120],
			["Déplacer vers le bas", 0, -120],
		] as const) {
			const before = await viewport(page);
			await button(page, name).click();
			await expect.poll(async () => (await viewport(page)).x).toBeCloseTo(before.x + dx, 3);
			expect((await viewport(page)).y).toBeCloseTo(before.y + dy, 3);
		}
		expect((await viewport(page)).zoom).toBe(start.zoom);
	});

	test("shows a small graph whole", async ({ page }) => {
		await openGraph(page, "small");
		expect(await nodesInFrame(page, ids)).toHaveLength(ids.length);
		expect((await viewport(page)).zoom).toBeLessThanOrEqual(1);
	});

	for (const width of [1280, 320]) {
		test(`frames an entry point among forty, at ${width} px, first and on Fit`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 720 });
			await openGraph(page, "large");
			const entries = layeredGraph()
				.nodes.filter((node) => node.entrypoint)
				.map((node) => node.id);
			expect(entries).toHaveLength(40);
			const expectFramed = async () => {
				await expect.poll(async () => (await viewport(page)).zoom).toBeCloseTo(0.6, 5);
				const visible = await nodesInFrame(page, entries);
				expect(visible.length).toBeGreaterThan(0);
				const highest = visible.toSorted((a, b) => a.y - b.y || a.x - b.x)[0]!;
				// 16 px from the corner, inside a frame of 1 px.
				expect(highest.x).toBeCloseTo(16, 0);
				expect(highest.y).toBeCloseTo(16, 0);
			};
			await expectFramed();
			for (let i = 0; i < 4; i++) await button(page, "Déplacer à droite").click();
			await button(page, "Zoom −").click();
			await button(page, "Ajuster").click();
			await expectFramed();
		});
	}

	test("only writes the names under 0.6", async ({ page }) => {
		await openGraph(page, "small");
		const type = graphNodes(page).first().getByText("Point d'entrée");
		await expect(type).toBeVisible();
		for (let i = 0; i < 6; i++) await button(page, "Zoom −").click();
		await expect(type).toBeHidden();
		await expect(graphNodes(page).first().getByText("ci.yml")).toBeVisible();
	});

	test("leaves the wheel to the page", async ({ page }) => {
		await openGraph(page, "small");
		await page.locator(".react-flow__pane").hover();
		const [before, scrolled] = [await viewport(page), await page.evaluate(() => window.scrollY)];
		await page.mouse.wheel(0, 200);
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrolled);
		expect(await viewport(page)).toEqual(before);
	});
});

test.describe("tabs and selection", () => {
	test("switches with the arrows, Home and End", async ({ page }) => {
		await openGraph(page, "small");
		await tab(page, "Graphe").focus();
		for (const [key, name] of [
			["ArrowRight", "Liste"],
			["ArrowRight", "Graphe"],
			["ArrowLeft", "Liste"],
			["Home", "Graphe"],
			["End", "Liste"],
		] as const) {
			await page.keyboard.press(key);
			await expect(tab(page, name)).toBeFocused();
			await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
			await expect(page.getByRole("tabpanel")).toHaveCount(1);
		}
		for (const target of await page.getByRole("tab").all()) {
			expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48);
		}
	});

	test("shows the detail, then the same node in the list, and back", async ({ page }) => {
		const messages = watchConsole(page);
		const repo = await openGraph(page, "listed");
		await expect(page.getByText("Sélectionnez un nœud (clic ou Entrée)")).toBeVisible();
		// A collapsed group of the list is opened again to show the node.
		await tab(page, "Liste").click();
		const ci = list(page).locator("details").first();
		await ci.locator("summary").click();
		await tab(page, "Graphe").click();

		const gone = page.getByRole("button", { name: /^Action example-org\/shared\/gone,/ });
		await gone.click();
		await expect(gone).toHaveAttribute("aria-pressed", "true");
		const panel = detail(page, "example-org/shared/gone@v1");
		await expect(panel).toContainText("Appelé par :");
		await expect(panel).toContainText("Appelle :inconnu");
		await expect(announcement(page)).toHaveText(
			"example-org/shared/gone@v1 sélectionné, non analysé : dépôt inaccessible (inexistant ou privé).",
		);

		await panel.getByRole("button", { name: "Voir dans la liste" }).click();
		await expect(tab(page, "Liste")).toHaveAttribute("aria-selected", "true");
		await expect(ci).toHaveAttribute("open", "");
		const row = list(page)
			.getByRole("button", { name: "example-org/shared/gone@v1", exact: true })
			.first();
		await expect(row).toBeFocused();
		await expect(row).toHaveAttribute("aria-expanded", "true");
		await expect(row).toBeInViewport();

		// A selection made in the list is the one of the graph.
		await list(page)
			.getByRole("button", { name: "example-org/shared/broken@v1", exact: true })
			.click();
		await tab(page, "Graphe").click();
		const broken = page.getByRole("button", { name: /^Action example-org\/shared\/broken,/ });
		await expect(broken).toHaveAttribute("aria-pressed", "true");
		await expect(broken).toHaveAttribute("tabindex", "0");
		await expect(gone).toHaveAttribute("aria-pressed", "false");
		await expect(detail(page, "example-org/shared/broken@v1")).toBeVisible();

		await chooseLanguage(page, "English");
		await expect(tab(page, "Graph")).toHaveAttribute("aria-selected", "true");
		await expect(
			page.getByRole("button", { name: /^Action example-org\/shared\/broken,/ }),
		).toHaveAttribute("aria-pressed", "true");
		await expectBackCalls(page.request, repo, 1);
		expect(messages).toEqual([]);
	});

	for (const width of [1280, 360]) {
		test(`brings a node picked in the list into the frame, at ${width} px`, async ({ page }) => {
			await page.setViewportSize({ width, height: 800 });
			await openGraph(page, "large");
			const { nodes } = layeredGraph();
			// A dependency of the last rank, out of the first framing.
			const target = nodes.at(-1)!;
			const inFrame = async () => (await nodesInFrame(page, [target.id])).length;
			await expect.poll(async () => (await viewport(page)).zoom).toBeCloseTo(0.6, 5);
			expect(await inFrame()).toBe(0);

			await tab(page, "Liste").click();
			const row = list(page).getByRole("button", { name: target.name, exact: true }).first();
			await row.click();
			await tab(page, "Graphe").click();
			await expect(graphNode(page, target.id)).toHaveAttribute("aria-pressed", "true");
			await expect.poll(inFrame).toBe(1);

			// Moved out of sight, then back through the list: shown again, at the same zoom.
			for (let i = 0; i < 8; i++) await button(page, "Déplacer à droite").click();
			await expect.poll(inFrame).toBe(0);
			await tab(page, "Liste").click();
			await tab(page, "Graphe").click();
			await expect.poll(inFrame).toBe(1);
			expect((await viewport(page)).zoom).toBeCloseTo(0.6, 5);
		});
	}

	test("Escape in the detail closes it and goes back to the node", async ({ page }) => {
		await openGraph(page, "listed");
		const cache = page.getByRole("button", { name: /^Action example-org\/shared\/cache,/ });
		await cache.click();
		const panel = detail(page, "example-org/shared/cache@v1");
		await panel.getByRole("button", { name: "Voir dans la liste" }).focus();
		await page.keyboard.press("Escape");
		await expect(panel).toHaveCount(0);
		await expect(cache).toBeFocused();
		await expect(cache).toHaveAttribute("aria-pressed", "false");
	});
});

/** Holds the engine until the returned function is called. */
async function holdEngine(page: Page) {
	const held: (() => Promise<void>)[] = [];
	let released = false;
	await page.route(/\/assets\/elk-worker/, async (route) => {
		if (released) await route.continue();
		else held.push(() => route.continue());
	});
	return async () => {
		released = true;
		await Promise.all(held.map((resume) => resume()));
	};
}

test.describe("layout in progress", () => {
	test("waits without moving anything, and never switches to the list", async ({ page }) => {
		const messages = watchConsole(page);
		const release = await holdEngine(page);
		// Cards of different heights in each language: another language computes the layout again.
		const repo = repoFor("limited");
		await openHydrated(page, `/analyse?repo=${repo}`);
		await expect(heading(page)).toHaveText(repo);
		await expect(graph(page)).toHaveAttribute("aria-busy", "true");
		await expect(graph(page)).toContainText("Préparation du graphe…");
		await expect(graph(page)).toContainText("17 nœuds et 15 liens à placer.");
		await expect(graphStatus(page)).toHaveText("Préparation du graphe. La liste est disponible.");
		await expect(button(page, "Ajuster")).toHaveCount(0);
		const before = (await graph(page).boundingBox())!;
		// After 5 s.
		await expect(graph(page)).toContainText("C'est plus long que prévu.", { timeout: 10_000 });
		await expect(graphStatus(page)).toHaveText(
			"Le graphe est toujours en préparation. La liste est disponible.",
		);
		await expect(tab(page, "Graphe")).toHaveAttribute("aria-selected", "true");

		const showList = button(page, "Voir la liste");
		await showList.click();
		await expect(tab(page, "Liste")).toBeFocused();
		await expect(list(page).locator("details")).toHaveCount(2);
		const scrolled = await page.evaluate(() => window.scrollY);

		await release();
		await expect(tab(page, "Graphe · prêt")).toBeVisible();
		await expect(graphStatus(page)).toHaveText("Graphe prêt.");
		// Nothing moved for the visitor.
		await expect(tab(page, "Liste")).toHaveAttribute("aria-selected", "true");
		await expect(tab(page, "Liste")).toBeFocused();
		expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);

		await tab(page, "Graphe · prêt").click();
		await expect(tab(page, "Graphe")).toHaveAttribute("aria-selected", "true");
		await expect(graphNodes(page)).toHaveCount(17);
		expect((await graph(page).boundingBox())!.height).toBe(before.height);

		// Opened once: another language, which computes the layout again, does not mark it again.
		await tab(page, "Liste").click();
		await chooseLanguage(page, "English");
		await expect
			.poll(() => page.evaluate(() => performance.getEntriesByName("graph-layout").length))
			.toBe(2);
		await expect(tab(page, "Graph")).toBeVisible();
		await expect(graphStatus(page)).toHaveText("Graph ready.");
		expect(messages).toEqual([]);
	});

	test("keeps the focus on the link when the graph arrives", async ({ page }) => {
		const release = await holdEngine(page);
		const repo = repoFor("small");
		await openHydrated(page, `/analyse?repo=${repo}`);
		await expect(graph(page)).toHaveAttribute("aria-busy", "true");
		await button(page, "Voir la liste").focus();
		await release();
		await expect(graphNodes(page)).toHaveCount(ids.length);
		await expect(button(page, "Voir la liste")).toBeFocused();
	});

	test("says that the graph could not be drawn, and leaves the list", async ({ page }) => {
		await page.route(/\/assets\/elk-worker/, (route) => route.abort());
		const repo = repoFor("small");
		await openHydrated(page, `/analyse?repo=${repo}`);
		const message = "Le graphe n'a pas pu être dessiné. La liste est complète.";
		await expect(graph(page)).toContainText(message);
		await expect(graph(page)).toHaveAttribute("aria-busy", "false");
		await expect(graphStatus(page)).toHaveText(message);
		await button(page, "Voir la liste").click();
		await expect(list(page).locator("details")).toHaveCount(2);
		await expectBackCalls(page.request, repo, 1);
	});
});

test("fits 320 px with a selection, in both languages", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await openGraph(page, "cut");
	await page.getByRole("button", { name: /^Action example-org\/shared\/gone,/ }).click();
	const noOverflow = async () =>
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	await noOverflow();
	await expect(detail(page, "example-org/shared/gone@v1")).toContainText(
		"D'autres liens peuvent manquer.",
	);
	await chooseLanguage(page, "English");
	await expect(button(page, "Fit")).toBeVisible();
	await noOverflow();
});
