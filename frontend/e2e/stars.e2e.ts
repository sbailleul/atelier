/** The stars of the graph (docs/design/identite-chara.md § 2.1), as a browser renders them. */
import { expect, type Page, test } from "@playwright/test";

import { graphNode, openGraph, viewport, watchConsole } from "./helpers.ts";

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

const star = (page: Page, id: string) => graphNode(page, id).locator("[data-star]");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Side of the star on screen, in pixels of the graph. */
async function side(page: Page, id: string) {
	const { zoom } = await viewport(page);
	return (await star(page, id).boundingBox())!.width / zoom;
}

async function expectStars(page: Page, expected: { node: number; entrypoint: number }) {
	for (const colorScheme of ["dark", "light"] as const) {
		await page.emulateMedia({ colorScheme });
		await expect(star(page, "partial")).toBeVisible();
		await expect(star(page, "ci")).toBeVisible();
		await expect(star(page, "nightly")).toBeVisible();
		expect(await side(page, "partial")).toBeCloseTo(expected.node, 0);
		expect(await side(page, "ci")).toBeCloseTo(expected.entrypoint, 0);
		// Outline and mark are those of the limitations, whatever the size of the star.
		await expect(graphNode(page, "nightly")).toHaveCSS("border-style", "dashed");
		await expect(graphNode(page, "nightly")).toHaveCSS("border-width", "3px");
		await expect(graphNode(page, "ci")).toHaveCSS("border-width", "3px");
		await expect(graphNode(page, "nightly").locator("[data-mark=missing]")).toBeVisible();
	}
}

test("the stars shine in both themes, and grow when zoomed out", async ({ page }) => {
	const messages = watchConsole(page);
	await openGraph(page, "limited");
	expect((await viewport(page)).zoom).toBeGreaterThanOrEqual(0.6 - 1e-6);
	await expectStars(page, { node: 10, entrypoint: 18 });

	// An entry point has a halo, and a node does not; the star is decoration.
	await expect(graphNode(page, "ci")).not.toHaveCSS("box-shadow", "none");
	await expect(graphNode(page, "partial")).toHaveCSS("box-shadow", "none");
	await expect(graphNode(page, "nightly")).toHaveCSS("box-shadow", "none");
	await expect(star(page, "ci")).toHaveAttribute("aria-hidden", "true");

	// Just under the readable zoom, then the lowest zoom.
	await button(page, "Zoom −").click();
	await expect(page.locator(".graph-view[data-compact]")).toHaveCount(1);
	expect((await viewport(page)).zoom).toBeLessThan(0.6);
	await expectStars(page, { node: 14, entrypoint: 18 });
	await expect(graphNode(page, "ci")).not.toHaveCSS("box-shadow", "none");

	for (let i = 0; i < 8; i++) await button(page, "Zoom −").click();
	await expect.poll(async () => (await viewport(page)).zoom).toBeCloseTo(0.4, 5);
	await expectStars(page, { node: 14, entrypoint: 18 });
	expect(messages).toEqual([]);
});

test("forced colors: the shapes stay, the colors are those of the system", async ({ page }) => {
	await openGraph(page, "limited");
	await page.emulateMedia({ forcedColors: "active" });
	for (const id of ["partial", "ci", "nightly"]) await expect(star(page, id)).toBeVisible();
	await expect(graphNode(page, "nightly")).toHaveCSS("border-style", "dashed");
	await expect(graphNode(page, "nightly")).toHaveCSS("border-width", "3px");
	await expect(graphNode(page, "ci")).toHaveCSS("border-style", "solid");
	await expect(graphNode(page, "ci")).toHaveCSS("border-width", "3px");
	const mark = graphNode(page, "nightly").locator("[data-mark=missing]");
	await expect(mark).toBeVisible();
	// The triangle and its sign are told apart.
	const fills = await mark.evaluate((svg) =>
		[".badge-body", ".badge-sign"].map(
			(selector) => getComputedStyle(svg.querySelector(selector)!).fill,
		),
	);
	expect(fills[0]).not.toBe(fills[1]);
	// The star of an entry point is told apart from the others.
	const stars = await Promise.all(
		["ci", "partial"].map((id) => star(page, id).evaluate((el) => getComputedStyle(el).fill)),
	);
	expect(stars[0]).not.toBe(stars[1]);
});
