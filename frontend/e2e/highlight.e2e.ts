/** The links of the node the visitor is on, on the production build and a fake back. */
import { expect, type Page, test } from "@playwright/test";

import { smallGraph } from "../src/graph/synthetic-graph.ts";
import { graphNode, graphNodes, linkedEdges, openGraph, viewport } from "./helpers.ts";

test.use({ locale: "fr-FR" });

const small = smallGraph();
const [ci, , checkout, build] = small.nodes.map((node) => node.id) as [
	string,
	string,
	string,
	string,
];

/** Incoming and outgoing. */
const linksOf = (id: string) =>
	small.edges
		.filter((edge) => edge.from === id || edge.to === id)
		.map((edge) => edge.id)
		.toSorted();

const view = (page: Page) => page.locator(".graph-view");
const away = (page: Page) => page.mouse.move(0, 0);

test("hovering a node brings out its incoming and outgoing links", async ({ page }) => {
	await openGraph(page, "small");
	await expect(page.locator(".react-flow__edge")).toHaveCount(small.edges.length);
	expect(await linkedEdges(page)).toEqual([]);

	await graphNode(page, build).hover();
	await expect.poll(() => linkedEdges(page)).toEqual(linksOf(build));
	await expect(view(page)).toHaveAttribute("data-highlighting");

	await graphNode(page, checkout).hover();
	await expect.poll(() => linkedEdges(page)).toEqual(linksOf(checkout));

	await away(page);
	await expect.poll(() => linkedEdges(page)).toEqual([]);
	await expect(view(page)).not.toHaveAttribute("data-highlighting");
});

test("does the same for the keyboard focus, which takes over a resting mouse", async ({ page }) => {
	await openGraph(page, "small");
	await graphNode(page, checkout).hover();
	await graphNodes(page).first().focus();
	await page.keyboard.press("Home");
	await expect.poll(() => linkedEdges(page)).toEqual(linksOf(ci));

	// From a node to the next, the highlight moves without ever being taken off.
	await view(page).evaluate((element) => {
		const seen = { removals: 0 };
		new MutationObserver(() => {
			if (!element.hasAttribute("data-highlighting")) seen.removals++;
		}).observe(element, { attributeFilter: ["data-highlighting"] });
		Object.assign(window, { seen });
	});
	await page.keyboard.press("ArrowRight");
	await expect.poll(() => linkedEdges(page)).toEqual(linksOf(checkout));
	expect(await page.evaluate(() => (window as unknown as { seen: object }).seen)).toEqual({
		removals: 0,
	});

	// Out of the graph: nothing is selected, so nothing stands out.
	await away(page);
	await page.keyboard.press("Tab");
	await expect.poll(() => linkedEdges(page)).toEqual([]);
});

test("keeps the links of the selected node, behind the hover and the focus", async ({ page }) => {
	await openGraph(page, "small");
	await graphNode(page, build).click();
	await away(page);
	// The click left the focus on the node: it is the selection that holds the links.
	await expect.poll(() => linkedEdges(page)).toEqual(linksOf(build));

	await graphNode(page, checkout).hover();
	await expect.poll(() => linkedEdges(page)).toEqual(linksOf(checkout));
	await away(page);
	await expect.poll(() => linkedEdges(page)).toEqual(linksOf(build));

	// A second click deselects, and leaving the node then leaves nothing.
	await graphNode(page, build).click();
	await away(page);
	await expect.poll(() => linkedEdges(page)).toEqual([]);

	// Escape on a node focused by a click: it is now used with the keyboard.
	await graphNode(page, checkout).click();
	await away(page);
	await page.keyboard.press("Escape");
	await expect(graphNode(page, checkout)).toHaveAttribute("aria-pressed", "false");
	await expect.poll(() => linkedEdges(page)).toEqual(linksOf(checkout));
});

test("neither lays out again nor touches a node", async ({ page }) => {
	await openGraph(page, "small");
	await expect(page.locator(".react-flow__edge")).toHaveCount(small.edges.length);
	const before = await viewport(page);
	await page.locator(".react-flow__nodes").evaluate((nodes) => {
		const changes = { count: 0 };
		new MutationObserver((records) => (changes.count += records.length)).observe(nodes, {
			subtree: true,
			childList: true,
			attributes: true,
			characterData: true,
		});
		Object.assign(window, { changes });
	});
	for (const id of [build, checkout]) {
		await graphNode(page, id).hover();
		await expect.poll(() => linkedEdges(page)).toEqual(linksOf(id));
	}
	await away(page);
	await expect.poll(() => linkedEdges(page)).toEqual([]);
	expect(await page.evaluate(() => (window as unknown as { changes: object }).changes)).toEqual({
		count: 0,
	});
	expect(await viewport(page)).toEqual(before);
	expect(await page.evaluate(() => performance.getEntriesByName("graph-layout").length)).toBe(1);
});

/** Stroke, width and dashes of every link, with its contrast against the background (WCAG). */
const strokes = (page: Page) =>
	page.locator(".react-flow__edge-path").evaluateAll((paths) => {
		const context = document.createElement("canvas").getContext("2d", {
			willReadFrequently: true,
		})!;
		const luminance = (color: string) => {
			context.fillStyle = color;
			context.fillRect(0, 0, 1, 1);
			const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((channel) => {
				const value = channel / 255;
				return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
		};
		const background = luminance(getComputedStyle(document.body).backgroundColor);
		return paths.map((path) => {
			const style = getComputedStyle(path);
			const [low, high] = [luminance(style.stroke), background].toSorted((a, b) => a - b);
			return {
				linked: path.closest("[data-linked]") !== null,
				width: Number.parseFloat(style.strokeWidth),
				color: style.stroke,
				dashes: style.strokeDasharray,
				contrast: (high! + 0.05) / (low! + 0.05),
			};
		});
	});

for (const scheme of ["light", "dark"] as const) {
	test(`stands out by its thickness too, with enough contrast, ${scheme}`, async ({ page }) => {
		await page.emulateMedia({ colorScheme: scheme });
		await openGraph(page, "small");
		await expect(page.locator(".react-flow__edge")).toHaveCount(small.edges.length);
		const plain = await strokes(page);

		await graphNode(page, build).hover();
		await expect.poll(() => linkedEdges(page)).toEqual(linksOf(build));
		const shown = await strokes(page);
		for (const [i, stroke] of shown.entries()) {
			// The dashes tell the kind of the link: they stay.
			expect(stroke.dashes).toBe(plain[i]!.dashes);
			expect(stroke.width).toBe(stroke.linked ? 3 : 1);
			expect(stroke.contrast).toBeGreaterThanOrEqual(3);
			expect(stroke.color).not.toBe(plain[i]!.color);
			if (!stroke.linked) expect(stroke.contrast).toBeLessThan(plain[i]!.contrast);
		}

		// The arrowheads fade with their lines.
		const faded = shown.find((stroke) => !stroke.linked)!.color;
		await expect(page.locator(".react-flow__marker polyline").first()).toHaveCSS("fill", faded);

		// Over the other links, and still under the nodes.
		const levels = await page.locator(".react-flow__edge").evaluateAll((edges) =>
			edges.map((edge) => ({
				linked: edge.querySelector("[data-linked]") !== null,
				level: getComputedStyle(edge.closest("svg")!).zIndex,
			})),
		);
		for (const { linked, level } of levels) expect(level).toBe(linked ? "1" : "0");
		await expect(page.locator(".react-flow__edges")).toHaveCSS("isolation", "isolate");
	});
}
