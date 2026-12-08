import { describe, expect, test } from "vitest";

import { type Box, clampZoom, fitViewport } from "./fit.ts";

const box = (x: number, y: number, entrypoint = false): Box => ({
	x,
	y,
	width: 176,
	height: 60,
	entrypoint,
});

/** Where a box lands on screen. */
function onScreen({ x, y, width, height }: Box, view: ReturnType<typeof fitViewport>) {
	return {
		left: x * view.zoom + view.x,
		top: y * view.zoom + view.y,
		right: (x + width) * view.zoom + view.x,
		bottom: (y + height) * view.zoom + view.y,
	};
}

test("shows a small graph whole, centered, never above 1", () => {
	const view = fitViewport([box(0, 0, true), box(240, 76)], { width: 800, height: 480 });
	expect(view.zoom).toBe(1);
	expect(view.x).toBe((800 - 416) / 2);
	expect(view.y).toBe((480 - 136) / 2);
});

test("zooms out to show everything, down to 0.6", () => {
	const boxes = [box(0, 0, true), box(900, 0)];
	const pane = { width: 800, height: 480 };
	const view = fitViewport(boxes, pane);
	expect(view.zoom).toBeGreaterThan(0.6);
	expect(view.zoom).toBeLessThan(1);
	for (const each of boxes) {
		expect(onScreen(each, view).left).toBeGreaterThanOrEqual(0);
		expect(onScreen(each, view).right).toBeLessThanOrEqual(800);
	}
});

describe("a graph too large for 0.6", () => {
	// Forty entry points in a column, none of them at the top of the drawing.
	const boxes = [
		box(500, 0),
		...Array.from({ length: 40 }, (_, i) => box(i % 2 ? 0 : 20, 300 + i * 300, true)),
		box(240, 40_000),
	];

	test.each([
		{ width: 320, height: 360 },
		{ width: 1200, height: 480 },
	])("anchors the highest entry point in the top-left corner of %o", (pane) => {
		const view = fitViewport(boxes, pane);
		expect(view.zoom).toBe(0.6);
		const entry = onScreen(boxes[1]!, view);
		expect(entry.left).toBeCloseTo(16);
		expect(entry.top).toBeCloseTo(16);
		expect(entry.right).toBeLessThanOrEqual(pane.width);
		expect(entry.bottom).toBeLessThanOrEqual(pane.height);
	});

	test("takes the leftmost of two entry points at the same height", () => {
		const view = fitViewport([box(3000, 0, true), box(0, 0, true)], { width: 320, height: 360 });
		expect(onScreen(box(0, 0), view).left).toBeCloseTo(16);
	});
});

test("bounds a zoom set by the program", () => {
	expect([0.1, 1, 9].map(clampZoom)).toEqual([0.4, 1, 2]);
});

test("has something to show without any node", () => {
	expect(fitViewport([], { width: 320, height: 360 })).toEqual({ x: 0, y: 0, zoom: 1 });
});
