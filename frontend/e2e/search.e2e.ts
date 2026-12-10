/** Search and filters of a result, common to the graph and the list, on a fake back. */
import { expect, type Page, test } from "@playwright/test";

import { announcement, expectBackCalls } from "./analysis-helpers.ts";
import {
	chooseLanguage,
	graphNode,
	linkedEdges,
	openGraph,
	tab,
	viewport,
	watchConsole,
} from "./helpers.ts";

test.use({ locale: "fr-FR" });

const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Rechercher un nœud" });
const results = (page: Page) => page.getByRole("list", { name: "Résultats de la recherche" });
const result = (page: Page, name: string | RegExp) => results(page).getByRole("button", { name });
const count = (page: Page) => page.locator("[data-search-count]");
const detail = (page: Page, name: string) =>
	page.getByRole("group", { name: `Détail du nœud : ${name}`, exact: true });

test("finds a node and shows it in the graph, then in the list", async ({ page, request }) => {
	const messages = watchConsole(page);
	const repo = await openGraph(page, "listed");
	await expect(results(page)).toHaveCount(0);
	await expect(count(page)).toHaveText("");

	await searchBox(page).fill("shared broken");
	await expect(count(page)).toHaveText("1 nœud trouvé");
	// With the keyboard: past the filters and the button that clears, to the result.
	for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
	await expect(result(page, /shared\/broken@v1/)).toBeFocused();
	await page.keyboard.press("Enter");

	await expect(graphNode(page, "broken")).toBeFocused();
	await expect(graphNode(page, "broken")).toBeInViewport({ ratio: 1 });
	await expect(graphNode(page, "broken")).toHaveAttribute("aria-pressed", "true");
	await expect(detail(page, "example-org/shared/broken@v1")).toBeVisible();
	await expect(result(page, /broken/)).toHaveAttribute("aria-current", "true");
	await expect(announcement(page)).toHaveText(
		"example-org/shared/broken@v1 sélectionné, non analysé : YAML invalide.",
	);

	// The same search on the list: the tab does not change, the occurrence is unfolded.
	await tab(page, "Liste").click();
	await expect(count(page)).toHaveText("1 nœud trouvé");
	await searchBox(page).fill("Release");
	await page.getByRole("region", { name: "Workflows" }).locator("summary").nth(1).click();
	await result(page, /^Release/).click();
	await expect(tab(page, "Liste")).toHaveAttribute("aria-selected", "true");
	const own = page.getByRole("button", { name: "Détail du nœud : Release" });
	await expect(own).toBeFocused();
	await expect(own).toHaveAttribute("aria-expanded", "true");
	await expect(detail(page, "Release")).toBeVisible();

	// Back on the graph, the node picked in the list is the selected one.
	await tab(page, "Graphe").click();
	await expect(graphNode(page, "release")).toHaveAttribute("aria-pressed", "true");
	await expect(graphNode(page, "release")).toBeInViewport();
	await expectBackCalls(request, repo, 1);
	expect(messages).toEqual([]);
});

test("brings a node of a zoomed out graph back to a readable size", async ({ page }) => {
	await openGraph(page, "large");
	const zoomOut = page.getByRole("button", { name: "Zoom −", exact: true });
	for (let i = 0; i < 6; i++) await zoomOut.click();
	await expect.poll(async () => (await viewport(page)).zoom).toBeLessThan(0.5);

	await searchBox(page).fill("level-3");
	await expect(count(page)).toHaveText("180 nœuds trouvés");
	const last = results(page).getByRole("button").last();
	await last.click();
	await expect.poll(async () => (await viewport(page)).zoom).toBeCloseTo(0.6);
	await expect(page.locator("button[data-node-id]:focus")).toBeInViewport({ ratio: 1 });
});

test("filters by type and by limitation, says when nothing matches", async ({ page }) => {
	await openGraph(page, "listed");
	const type = page.getByRole("combobox", { name: "Type de nœud" });
	const limited = page.getByRole("checkbox", { name: "Seulement les nœuds avec une limitation" });

	await type.selectOption({ label: "Point d'entrée" });
	await expect(count(page)).toHaveText("2 nœuds trouvés");
	await limited.check();
	await expect(count(page)).toHaveText("Aucun nœud ne correspond.");
	await expect(results(page)).toHaveCount(0);

	await type.selectOption({ label: "Tous les types" });
	await expect(count(page)).toHaveText("5 nœuds trouvés");
	await expect(result(page, /gone/)).toContainText("Dépôt inaccessible");

	await chooseLanguage(page, "English");
	await expect(count(page)).toHaveText("5 nodes found");

	await page.getByRole("button", { name: "Clear the search" }).click();
	await expect(page.getByRole("searchbox", { name: "Search for a node" })).toBeFocused();
	await expect(limited).toHaveCount(0);
	await expect(count(page)).toHaveText("");
});

test("fits 320 px with results, in both languages", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await openGraph(page, "listed");
	await searchBox(page).fill("example-org");
	const noOverflow = async () =>
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	await noOverflow();
	await chooseLanguage(page, "English");
	await noOverflow();
});

test("does not fade the links for a node without any", async ({ page }) => {
	await openGraph(page, "limited");
	await searchBox(page).fill("Nightly");
	await result(page, /^Nightly/).click();
	await expect(graphNode(page, "nightly")).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator(".graph-view")).not.toHaveAttribute("data-highlighting");
});

test("forgets the hovered node when the graph is hidden", async ({ page }) => {
	await openGraph(page, "small");
	await page.locator("button[data-node-id]").first().hover();
	await expect.poll(async () => (await linkedEdges(page)).length).toBeGreaterThan(0);
	// With the keyboard: the mouse does not move.
	await tab(page, "Graphe").focus();
	await page.keyboard.press("ArrowRight");
	await expect(tab(page, "Liste")).toHaveAttribute("aria-selected", "true");
	await page.keyboard.press("ArrowLeft");
	await expect(tab(page, "Graphe")).toHaveAttribute("aria-selected", "true");
	await expect.poll(() => linkedEdges(page)).toEqual([]);
});
