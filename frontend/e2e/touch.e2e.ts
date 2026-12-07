/**
 * One finger scrolls the page, two fingers move and zoom the graph. Touches are injected through
 * the DevTools protocol (Chromium only): no real device here.
 */
import { devices, expect, type Page, test } from "@playwright/test";

import { openLab, viewport } from "./helpers.ts";

const { defaultBrowserType: _ignored, ...phone } = devices["Pixel 7"];
test.use(phone);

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

async function center(page: Page): Promise<Point> {
	const box = (await page.locator(".react-flow__pane").boundingBox())!;
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

async function oneFinger(page: Page) {
	const { x, y } = await center(page);
	await swipe(page, [{ x, y: y + 120 }], [{ x, y: y - 120 }]);
	await page.waitForFunction(() => new Promise((r) => requestAnimationFrame(() => r(true))));
}

async function twoFingers(page: Page) {
	const { x, y } = await center(page);
	// Both move right and apart: pan and zoom.
	await swipe(
		page,
		[
			{ x: x - 40, y },
			{ x: x + 40, y },
		],
		[
			{ x: x - 50, y: y + 40 },
			{ x: x + 110, y: y + 40 },
		],
	);
}

// Records that library settings alone do not meet the condition: see docs/veille.
test("library settings alone: one finger moves the graph, not the page", async ({ page }) => {
	await openLab(page);
	const before = await viewport(page);
	await oneFinger(page);
	await expect.poll(async () => (await viewport(page)).y).toBeLessThan(before.y);
	expect(await scrollY(page)).toBe(0);
});

test.describe("with the candidate single-touch filter", () => {
	test("one finger scrolls the page and leaves the graph still", async ({ page }) => {
		await openLab(page, "?touch=filtered");
		const before = await viewport(page);
		await oneFinger(page);
		await expect.poll(() => scrollY(page)).toBeGreaterThan(0);
		expect(await viewport(page)).toEqual(before);
	});

	test("two fingers move and zoom the graph, not the page", async ({ page }) => {
		await openLab(page, "?touch=filtered");
		const before = await viewport(page);
		await twoFingers(page);
		await expect.poll(async () => (await viewport(page)).zoom).toBeGreaterThan(before.zoom);
		expect((await viewport(page)).y).not.toBe(before.y);
		expect(await scrollY(page)).toBe(0);
	});

	test("a tap still selects a node", async ({ page }) => {
		await openLab(page, "?touch=filtered");
		const node = page.locator("button[data-node-id]").first();
		await node.tap();
		await expect(node).toHaveAttribute("aria-pressed", "true");
	});
});

test("buttons are at least 48 px and need no gesture", async ({ page }) => {
	await openLab(page);
	for (const name of ["Zoom +", "Zoom −", "Ajuster", "Déplacer à gauche", "Déplacer à droite"]) {
		const box = (await page.getByRole("button", { name }).boundingBox())!;
		expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
	}
	const before = await viewport(page);
	await page.getByRole("button", { name: "Déplacer à droite" }).tap();
	await expect.poll(async () => (await viewport(page)).x).toBeLessThan(before.x);
});
