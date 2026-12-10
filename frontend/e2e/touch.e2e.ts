/**
 * One finger scrolls the page, two fingers move and zoom the graph. Touches are injected through
 * the DevTools protocol (Chromium only): the try on real devices of ADR 0007 is still to be done.
 */
import { devices, expect, type Page, test } from "@playwright/test";

import { smallGraph } from "../src/graph/synthetic-graph.ts";
import { chooseLanguage, graphNodes, linkedEdges, openGraph, viewport } from "./helpers.ts";

const { defaultBrowserType: _ignored, ...phone } = devices["Pixel 7"];
test.use({ ...phone, locale: "fr-FR" });

type Point = { x: number; y: number };

/** Moves one or two fingers; the second one lands after the first, as with a real hand. */
async function swipe(page: Page, from: Point[], to: Point[], steps = 12) {
	const session = await page.context().newCDPSession(page);
	const at = (points: Point[]) => points.map((point, id) => ({ ...point, id }));
	for (let count = 1; count <= from.length; count++) {
		await session.send("Input.dispatchTouchEvent", {
			type: "touchStart",
			touchPoints: at(from.slice(0, count)),
		});
	}
	for (let step = 1; step <= steps; step++) {
		const touchPoints = at(
			from.map((start, i) => ({
				x: start.x + ((to[i]!.x - start.x) * step) / steps,
				y: start.y + ((to[i]!.y - start.y) * step) / steps,
			})),
		);
		await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints });
	}
	await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	await session.detach();
}

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** Two frames: a scroll started by a gesture is applied by then. */
const painted = (page: Page) =>
	page.evaluate(
		() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
	);

/** The graph in the middle of the screen, with room to scroll the page both ways. */
async function center(page: Page): Promise<Point> {
	const pane = page.locator(".react-flow__pane");
	await pane.evaluate((element) => element.scrollIntoView({ block: "center" }));
	const box = (await pane.boundingBox())!;
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("one finger scrolls the page and leaves the graph still", async ({ page }) => {
	await openGraph(page, "small");
	const { x, y } = await center(page);
	const [before, scrolled] = [await viewport(page), await scrollY(page)];
	await swipe(page, [{ x, y: y + 120 }], [{ x, y: y - 120 }]);
	await expect.poll(() => scrollY(page)).toBeGreaterThan(scrolled);
	expect(await viewport(page)).toEqual(before);
});

test("two fingers move and zoom the graph, not the page", async ({ page }) => {
	await openGraph(page, "small");
	const { x, y } = await center(page);
	const [before, scrolled] = [await viewport(page), await scrollY(page)];
	// Both go up and apart. Up is the direction in which a page left to scroll would move.
	await swipe(
		page,
		[
			{ x: x - 40, y: y + 60 },
			{ x: x + 40, y: y + 60 },
		],
		[
			{ x: x - 80, y: y - 60 },
			{ x: x + 80, y: y - 60 },
		],
	);
	await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(before.zoom);
	expect((await viewport(page)).y).not.toBe(before.y);
	await painted(page);
	expect(await scrollY(page)).toBe(scrolled);
});

test("a tap selects a node and brings its detail under the graph", async ({ page }) => {
	await openGraph(page, "small");
	const node = graphNodes(page).first();
	await node.tap();
	await expect(node).toHaveAttribute("aria-pressed", "true");
	await expect(page.getByRole("group", { name: /^Détail du nœud :/ })).toBeInViewport();
});

test("a tapped node keeps its links out until it is tapped again", async ({ page }) => {
	await openGraph(page, "small");
	const node = graphNodes(page).first();
	const id = await node.getAttribute("data-node-id");
	const links = smallGraph()
		.edges.filter((edge) => edge.from === id || edge.to === id)
		.map((edge) => edge.id)
		.toSorted();
	await node.tap();
	await expect.poll(() => linkedEdges(page)).toEqual(links);
	// The browser leaves the focus and its imitation of the mouse on the node: neither counts.
	await node.tap();
	await expect(node).toHaveAttribute("aria-pressed", "false");
	await expect.poll(() => linkedEdges(page)).toEqual([]);
});

test("says how to move, with buttons of 48 px that need no gesture", async ({ page }) => {
	await openGraph(page, "small");
	await expect(page.getByText("Un doigt fait défiler la page.", { exact: false })).toBeVisible();
	for (const name of ["Zoom +", "Zoom −", "Ajuster", "Déplacer à gauche", "Déplacer à droite"]) {
		const box = (await page.getByRole("button", { name }).boundingBox())!;
		expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
	}
	const before = await viewport(page);
	await page.getByRole("button", { name: "Déplacer à droite" }).tap();
	await expect.poll(async () => (await viewport(page)).x).toBeLessThan(before.x);
});

const COMMANDS = {
	Français: ["Zoom +", "Zoom −", "Ajuster", "Déplacer à gauche", "Déplacer vers le haut"],
	English: ["Zoom in", "Zoom out", "Fit", "Move left", "Move up"],
};

for (const width of [360, 320]) {
	test(`the text of each command fits on one line in its button, at ${width} px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 740 });
		await openGraph(page, "small");
		for (const [language, names] of Object.entries(COMMANDS)) {
			await chooseLanguage(page, language);
			for (const name of names) {
				const button = page.getByRole("button", { name, exact: true });
				const { lines, spill, size } = await button.evaluate((element) => {
					const range = document.createRange();
					range.selectNodeContents(element);
					const text = range.getBoundingClientRect();
					const box = element.getBoundingClientRect();
					return {
						lines: range.getClientRects().length,
						spill: Math.max(box.left - text.left, text.right - box.right),
						size: Math.min(box.width, box.height),
					};
				});
				expect.soft(lines, `lines of "${name}"`).toBe(1);
				expect.soft(spill, `overflow of "${name}"`).toBeLessThanOrEqual(0);
				expect.soft(size, `target of "${name}"`).toBeGreaterThanOrEqual(48);
			}
			const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
			expect(scrollWidth).toBeLessThanOrEqual(width);
		}
	});
}
