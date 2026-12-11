/** Search and filters of a result, common to the graph and the list, on a fake back. */
import { expect, type Page, test } from "@playwright/test";

import { announcement, expectBackCalls, heading, repoFor } from "./analysis-helpers.ts";
import {
	chooseLanguage,
	graphNode,
	graphNodes,
	linkedEdges,
	openGraph,
	openHydrated,
	tab,
	viewport,
	watchConsole,
} from "./helpers.ts";

test.use({ locale: "fr-FR" });

const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Rechercher un nœud" });
const toggle = (page: Page) => page.getByRole("button", { name: /^Rechercher et filtrer/ });
const typeFilter = (page: Page) => page.getByRole("combobox", { name: "Type de nœud" });
const limitedOnly = (page: Page) =>
	page.getByRole("checkbox", { name: "Seulement les nœuds avec une limitation" });
const results = (page: Page) => page.getByRole("list", { name: "Résultats de la recherche" });
const result = (page: Page, name: string | RegExp) => results(page).getByRole("button", { name });
const count = (page: Page) => page.locator("[data-search-count]");
const detail = (page: Page, name: string) =>
	page.getByRole("group", { name: `Détail du nœud : ${name}`, exact: true });

const BROKEN = "example-org/shared/broken@v1";

const narrow = (page: Page, width = 360) => page.setViewportSize({ width, height: 740 });

/** Opens a result whose graph is not drawn: the engine is held back or never comes. */
async function openUndrawn(page: Page) {
	const repo = repoFor("listed");
	await openHydrated(page, `/analyze?repo=${repo}`);
	await expect(heading(page)).toHaveText(repo);
	return repo;
}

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
	await expect(detail(page, BROKEN)).toBeVisible();
	await expect(result(page, /broken/)).toHaveAttribute("aria-current", "true");
	await expect(announcement(page)).toHaveText(
		`${BROKEN} sélectionné, non analysé : YAML invalide.`,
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

test("is folded on a narrow screen, and keeps what was asked", async ({ page }) => {
	await narrow(page);
	await openGraph(page, "listed");
	await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
	await expect(searchBox(page)).toBeHidden();
	expect((await toggle(page).boundingBox())!.height).toBeGreaterThanOrEqual(48);

	await toggle(page).focus();
	await page.keyboard.press("Enter");
	await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
	await expect(toggle(page)).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(searchBox(page)).toBeFocused();

	await searchBox(page).fill("shared");
	await typeFilter(page).selectOption({ label: "Action" });
	await expect(toggle(page)).toHaveText("Rechercher et filtrer");
	await toggle(page).click();
	await expect(searchBox(page)).toBeHidden();
	await expect(toggle(page)).toHaveText(/^Rechercher et filtrer\s*4 nœuds trouvés$/);
	await toggle(page).click();
	await expect(searchBox(page)).toHaveValue("shared");
	await expect(typeFilter(page)).toHaveValue("action");

	await searchBox(page).fill("nothing like this");
	await toggle(page).click();
	await expect(toggle(page)).toHaveText(/^Rechercher et filtrer\s*Aucun nœud ne correspond\.$/);
});

test("is always unfolded on a wide screen", async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await openGraph(page, "listed");
	await expect(searchBox(page)).toBeVisible();
	await expect(toggle(page)).toBeHidden();
});

test("folds on a choice and shows the node of the graph", async ({ page }) => {
	await narrow(page);
	await openGraph(page, "listed");
	await toggle(page).click();
	await searchBox(page).fill("broken");
	await result(page, /broken/).click();
	await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
	await expect(graphNode(page, "broken")).toBeFocused();
	await expect(graphNode(page, "broken")).toBeInViewport({ ratio: 1 });
});

test("folds on a choice and shows the occurrence of the list with its detail", async ({ page }) => {
	await narrow(page);
	await openGraph(page, "listed");
	await tab(page, "Liste").click();
	await toggle(page).click();
	await searchBox(page).fill("broken");
	await result(page, /broken/).click();
	await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
	const occurrence = page
		.getByRole("region", { name: "Workflows" })
		.getByRole("button", { name: BROKEN, exact: true });
	await expect(occurrence).toBeFocused();
	await expect(detail(page, BROKEN)).toBeInViewport({ ratio: 1 });
	// At the top of the window.
	expect((await occurrence.boundingBox())!.y).toBeLessThan(8);
});

test("has one tab stop among many results, and moves with the arrows", async ({ page }) => {
	await openGraph(page, "large");
	await searchBox(page).fill("level-3");
	await expect(count(page)).toHaveText("180 nœuds trouvés");
	const all = results(page).getByRole("button");
	await expect(results(page)).toHaveAccessibleDescription(
		"Flèches haut et bas pour parcourir les résultats.",
	);

	await page.getByRole("button", { name: "Effacer la recherche" }).focus();
	await page.keyboard.press("Tab");
	await expect(all.first()).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(tab(page, "Graphe")).toBeFocused();
	await page.keyboard.press("Shift+Tab");
	await expect(all.first()).toBeFocused();

	await page.keyboard.press("ArrowDown");
	await expect(all.nth(1)).toBeFocused();
	await page.keyboard.press("ArrowUp");
	await expect(all.first()).toBeFocused();
	await page.keyboard.press("End");
	await expect(all.last()).toBeFocused();
	await expect(all.last()).toBeInViewport();
	// No loop.
	await page.keyboard.press("ArrowDown");
	await expect(all.last()).toBeFocused();
	// The tab stop followed.
	await page.keyboard.press("Tab");
	await expect(tab(page, "Graphe")).toBeFocused();
	await page.keyboard.press("Shift+Tab");
	await expect(all.last()).toBeFocused();
	await page.keyboard.press("Home");
	await expect(all.first()).toBeFocused();
	await page.keyboard.press("ArrowUp");
	await expect(searchBox(page)).toBeFocused();
	await page.keyboard.press("ArrowDown");
	await expect(all.first()).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(searchBox(page)).toBeFocused();
	await expect(searchBox(page)).toHaveValue("level-3");
});

test("goes to the results with Enter, without choosing one", async ({ page }) => {
	await openGraph(page, "listed");
	await searchBox(page).fill("shared");
	const before = await announcement(page).textContent();
	await searchBox(page).press("Enter");
	await expect(results(page).getByRole("button").first()).toBeFocused();
	await expect(results(page).locator("[aria-current]")).toHaveCount(0);
	await expect(page.locator('button[data-node-id][aria-pressed="true"]')).toHaveCount(0);
	await expect(announcement(page)).toHaveText(before ?? "");

	await searchBox(page).fill("nothing like this");
	await searchBox(page).press("Enter");
	await expect(searchBox(page)).toBeFocused();
});

test("shows the detail while the graph is being prepared", async ({ page }) => {
	const held: (() => Promise<void>)[] = [];
	await page.route(/\/assets\/elk-worker/, (route) => void held.push(() => route.continue()));
	await narrow(page);
	await openUndrawn(page);
	await toggle(page).click();
	await searchBox(page).fill("broken");
	await result(page, /broken/).click();

	const shown = detail(page, BROKEN);
	await expect(shown).toBeFocused();
	await expect(shown).toBeInViewport({ ratio: 1 });
	await expect(tab(page, "Graphe")).toHaveAttribute("aria-selected", "true");
	await expect(graphNodes(page)).toHaveCount(0);

	await expect.poll(() => held.length).toBeGreaterThan(0);
	for (const resume of held) await resume();
	await expect(graphNode(page, "broken")).toHaveAttribute("aria-pressed", "true");
	await expect(shown).toBeFocused();
	// In its frame, which the visitor may have to scroll back to.
	await graphNode(page, "broken").scrollIntoViewIfNeeded();
	await expect(graphNode(page, "broken")).toBeInViewport({ ratio: 1 });
});

test("shows the detail when the graph cannot be drawn", async ({ page }) => {
	await page.route(/\/assets\/elk-worker/, (route) => route.abort());
	await openUndrawn(page);
	await expect(page.getByRole("group", { name: /^Graphe des dépendances/ })).toContainText(
		"Le graphe n'a pas pu être dessiné.",
	);
	await searchBox(page).fill("broken");
	await result(page, /broken/).click();

	const shown = detail(page, BROKEN);
	await expect(shown).toBeFocused();
	await expect(shown).toBeInViewport();
	// Escape would have nowhere to send the focus: it does nothing.
	await page.keyboard.press("Escape");
	await expect(shown).toBeFocused();
	await shown.getByRole("button", { name: "Voir dans la liste" }).click();
	await expect(tab(page, "Liste")).toHaveAttribute("aria-selected", "true");
	await expect(
		page
			.getByRole("region", { name: "Workflows" })
			.getByRole("button", { name: BROKEN, exact: true }),
	).toBeFocused();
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

	await typeFilter(page).selectOption({ label: "Point d'entrée" });
	await expect(count(page)).toHaveText("2 nœuds trouvés");
	await limitedOnly(page).check();
	await expect(count(page)).toHaveText("Aucun nœud ne correspond.");
	await expect(results(page)).toHaveCount(0);

	await typeFilter(page).selectOption({ label: "Tous les types" });
	await expect(count(page)).toHaveText("5 nœuds trouvés");
	await expect(result(page, /gone/)).toContainText("Dépôt inaccessible");

	await chooseLanguage(page, "English");
	await expect(count(page)).toHaveText("5 nodes found");

	await page.getByRole("button", { name: "Clear the search" }).click();
	await expect(page.getByRole("searchbox", { name: "Search for a node" })).toBeFocused();
	await expect(
		page.getByRole("checkbox", { name: "Only nodes with a limitation" }),
	).not.toBeChecked();
	await expect(count(page)).toHaveText("");
});

test("fits 320 px with results, in both languages", async ({ page }) => {
	await narrow(page, 320);
	await openGraph(page, "listed");
	await toggle(page).click();
	await searchBox(page).fill("example-org");
	await expect(results(page)).toBeVisible();
	const noOverflow = async () =>
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	await noOverflow();
	await chooseLanguage(page, "English");
	await expect(page.getByRole("button", { name: "Search and filter" })).toHaveAttribute(
		"aria-expanded",
		"true",
	);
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
