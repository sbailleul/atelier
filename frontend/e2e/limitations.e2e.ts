/** The limitations of a result as a browser renders them, on made up data. */
import { expect, type Page, test } from "@playwright/test";

import { limitedAnalysisOf } from "../src/analysis/fixtures.ts";
import { announcement, heading, repoFor } from "./analysis-helpers.ts";
import {
	chooseLanguage,
	graphNode,
	graphNodes,
	openGraph,
	openHydrated,
	tab,
	viewport,
	watchConsole,
} from "./helpers.ts";

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

const limited = limitedAnalysisOf("o/r");
const unread = limited.nodes.filter((node) => node.status !== "analyzed" && node.id !== "image");

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const mark = (page: Page, id: string) => graphNode(page, id).locator("[data-mark]");
const compact = (page: Page) => page.locator(".graph-view[data-compact]");

/** The box of a mark on screen, and where the corner of its node is, at the current zoom. */
async function measure(page: Page, id: string) {
	const { zoom } = await viewport(page);
	const node = (await graphNode(page, id).boundingBox())!;
	const badge = (await mark(page, id).boundingBox())!;
	return {
		/** Side of the mark, in pixels of the graph. */
		size: badge.width / zoom,
		fromRight: Math.abs(badge.x + badge.width / 2 - (node.x + node.width)),
		fromTop: Math.abs(badge.y + badge.height / 2 - node.y),
	};
}

/** Nothing clips the mark: no ancestor under the frame hides what overflows. */
const clippedBy = (page: Page, id: string) =>
	mark(page, id).evaluate((badge) => {
		const clipping: string[] = [];
		for (let el = badge.parentElement; el; el = el.parentElement) {
			if (el.classList.contains("react-flow__renderer") || el.classList.contains("react-flow")) {
				break;
			}
			const { overflow, contain, clipPath } = getComputedStyle(el);
			if (overflow !== "visible" || contain !== "none" || clipPath !== "none") {
				clipping.push(el.className);
			}
		}
		return clipping;
	});

async function zoomOutFully(page: Page) {
	for (let i = 0; i < 8; i++) await button(page, "Zoom −").click();
	await expect.poll(async () => (await viewport(page)).zoom).toBeCloseTo(0.4, 5);
}

test("marks the nodes on their corner, enlarged under the readable zoom", async ({ page }) => {
	const messages = watchConsole(page);
	await openGraph(page, "limited");
	await expect(page.locator("button[data-node-id] [data-mark=missing]")).toHaveCount(unread.length);
	await expect(page.locator("button[data-node-id] [data-mark=omitted]")).toHaveCount(2);
	await expect(mark(page, "image")).toHaveCount(0);

	// Dashed, with the thickness of an entry point, whether it was read or not.
	await expect(graphNode(page, "nightly")).toHaveCSS("border-style", "dashed");
	await expect(graphNode(page, "nightly")).toHaveCSS("border-width", "3px");
	await expect(graphNode(page, "ci")).toHaveCSS("border-style", "solid");
	await expect(graphNode(page, "ci")).toHaveCSS("border-width", "3px");

	const { zoom } = await viewport(page);
	expect(zoom).toBeGreaterThanOrEqual(0.6 - 1e-6);
	for (const id of ["nightly", "partial", "quota"]) {
		const { size, fromRight, fromTop } = await measure(page, id);
		expect(size).toBeCloseTo(20, 0);
		expect(fromRight).toBeLessThan(1);
		expect(fromTop).toBeLessThan(1);
		expect(await clippedBy(page, id)).toEqual([]);
	}
	const heightsBefore = await graphNodes(page).evaluateAll((all) =>
		all.map((node) => (node as HTMLElement).offsetHeight),
	);

	// Just under the bound, then the lowest zoom.
	await button(page, "Zoom −").click();
	await expect(compact(page)).toHaveCount(1);
	for (const colorScheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme });
		for (const id of ["nightly", "partial"]) {
			await expect(mark(page, id)).toBeVisible();
			expect((await measure(page, id)).size).toBeCloseTo(32, 0);
		}
	}
	await zoomOutFully(page);
	await expect(graphNode(page, "nightly").getByText("Illisible")).toBeHidden();
	await expect(mark(page, "nightly")).toBeVisible();
	const { size, fromRight, fromTop } = await measure(page, "nightly");
	expect(size).toBeCloseTo(32, 0);
	expect(fromRight).toBeLessThan(1);
	expect(fromTop).toBeLessThan(1);
	expect(await clippedBy(page, "nightly")).toEqual([]);
	// The enlarged mark does not change the room of any node.
	expect(
		await graphNodes(page).evaluateAll((all) =>
			all.map((node) => (node as HTMLElement).offsetHeight),
		),
	).toEqual(heightsBefore);
	expect(messages).toEqual([]);
});

test("says the same in the graph and in the list, in both languages", async ({ page }) => {
	await openGraph(page, "limited");
	const name =
		"Action example-org/shared/partial, version v1, appelé par 1 nœud, analysé, dépendances omises";
	await expect(button(page, name)).toContainText("Dépendances omises");
	await button(page, name).click();
	await expect(announcement(page)).toHaveText(
		"example-org/shared/partial@v1 sélectionné, analysé, dépendances omises.",
	);
	const detail = page.getByRole("group", { name: /^Détail du nœud : / });
	await expect(detail).toContainText("aucun affiché");
	await expect(detail).toContainText("Certaines dépendances de ce nœud sont omises");
	await expect(page.getByText(/^Légende :/)).toContainText("rond « … » = dépendances omises");

	await tab(page, "Liste").click();
	const list = page.getByRole("region", { name: "Workflows" });
	await expect(
		list.getByRole("button", { name: "example-org/shared/quota@v1" }),
	).toHaveAccessibleDescription("Action · dépôt externe Non analysé : quota GitHub");
	await chooseLanguage(page, "English");
	await expect(
		list.getByRole("button", { name: "example-org/shared/denied@v1" }),
	).toHaveAccessibleDescription("Action · external repository Access denied by GitHub");
});

test("holds the longest texts in 320 px, in both languages", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	const repo = repoFor("limited");
	await openHydrated(page, `/analyse?repo=${repo}`);
	await expect(heading(page)).toHaveText(repo);
	await expect(graphNodes(page).first()).toBeAttached({ timeout: 60_000 });

	const check = async () => {
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
		const problems = await graphNodes(page).evaluateAll((buttons) => {
			const boxes = buttons.map((node) => node.getBoundingClientRect());
			let overlaps = 0;
			for (const [i, a] of boxes.entries()) {
				for (const b of boxes.slice(i + 1)) {
					if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) {
						overlaps++;
					}
				}
			}
			// The mark is out of the flow: it adds nothing to the content of its node.
			return { overlaps, clipped: buttons.filter((n) => n.scrollHeight > n.clientHeight).length };
		});
		expect(problems).toEqual({ overlaps: 0, clipped: 0 });
	};
	await check();
	await chooseLanguage(page, "English");
	await expect(page.getByText(/^Legend:/)).toBeVisible();
	await check();
	await tab(page, "List").click();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
