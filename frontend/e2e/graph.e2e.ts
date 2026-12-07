/** Exit conditions of ADR 0007 that jsdom cannot check, on the production build. */
import { expect, type Page, test } from "@playwright/test";

import { layoutGraph } from "../src/graph/layout.ts";
import { layeredGraph, smallGraph } from "../src/lab/synthetic-graph.ts";
import { focusedId, graphNodes, mountedIds, openLab, viewport, watchConsole } from "./helpers.ts";

const small = smallGraph();
const ids = small.nodes.map((node) => node.id);

test.describe("server rendering", () => {
	test("renders the fallback and both stylesheets, without the graph", async ({ request }) => {
		const response = await request.get("/lab/graph");
		expect(response.status()).toBe(200);
		const html = await response.text();
		expect(html).toContain("Chargement du graphe");
		expect(html).not.toContain("react-flow");
		const sheets = [...html.matchAll(/rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
		expect(sheets).toEqual([expect.stringContaining("styles-"), expect.stringContaining("base-")]);
	});

	test("hydrates without warning and without layout shift", async ({ page }) => {
		const messages = watchConsole(page);
		await page.addInitScript(() => {
			const shifts: number[] = [];
			Object.assign(window, { shifts });
			new PerformanceObserver((list) => {
				for (const entry of list.getEntries()) {
					shifts.push((entry as PerformanceEntry & { value: number }).value);
				}
			}).observe({ type: "layout-shift", buffered: true });
		});
		await openLab(page);
		await expect(graphNodes(page)).toHaveCount(ids.length);
		const shift = await page.evaluate(async () => {
			await new Promise((resolve) => setTimeout(resolve, 500));
			const { shifts } = window as unknown as { shifts: number[] };
			return shifts.reduce((sum, value) => sum + value, 0);
		});
		// Same box for the fallback and the graph. "Good" CLS is 0.1; only the controls appear.
		expect(shift).toBeLessThan(0.01);
		expect(messages).toEqual([]);
	});

	test("ranks the library CSS under ours", async ({ page }) => {
		await openLab(page);
		await expect(page.locator(".react-flow__pane")).toHaveCSS("touch-action", "pan-y");
		await expect(page.locator(".react-flow__node").first()).toHaveCSS("position", "absolute");
	});
});

test.describe("order, identifiers and layout", () => {
	test("keeps the DOM in the order of `nodes`, also after a selection", async ({ page }) => {
		await openLab(page);
		expect(await mountedIds(page)).toEqual(ids);
		await graphNodes(page).nth(3).click();
		await expect(graphNodes(page).nth(3)).toHaveAttribute("aria-pressed", "true");
		expect(await mountedIds(page)).toEqual(ids);
	});

	test("keeps the order of `nodes` when only visible nodes are rendered", async ({ page }) => {
		await openLab(page, "?size=large&cull=on");
		const order = layeredGraph().nodes.map((node) => node.id);
		for (let step = 0; step < 3; step++) {
			const mounted = await mountedIds(page);
			expect(mounted.length).toBeLessThan(order.length);
			expect(mounted).toEqual(order.filter((id) => mounted.includes(id)));
			for (let i = 0; i < 4; i++) {
				await page.getByRole("button", { name: "Déplacer vers le haut" }).click();
			}
		}
	});

	test("passes ids with `/`, `@` and `:` through, without collision", async ({ page }) => {
		const messages = watchConsole(page);
		await openLab(page);
		for (const id of ids) {
			const wrapper = page.locator(`.react-flow__node[data-id="${id}"]`);
			await expect(wrapper).toHaveCount(1);
			await expect(wrapper.locator("button")).toHaveAttribute("data-node-id", id);
		}
		// Every link is drawn, the cycle and the self loop included.
		await expect(page.locator(".react-flow__edge")).toHaveCount(small.edges.length);
		for (const edge of small.edges) {
			const path = page.locator(`.react-flow__edge[data-id="${edge.id}"] path`).first();
			await expect(path).toHaveAttribute("d", /^M/);
		}
		expect(messages).toEqual([]);
	});

	test("draws the positions computed in Node, with the node size used for them", async ({
		page,
	}) => {
		await openLab(page);
		const expected = layoutGraph(small);
		for (const [id, { x, y }] of expected) {
			const wrapper = page.locator(`.react-flow__node[data-id="${id}"]`);
			await expect(wrapper).toHaveCSS("transform", `matrix(1, 0, 0, 1, ${x}, ${y})`);
			await expect(wrapper).toHaveCSS("width", "176px");
			await expect(wrapper).toHaveCSS("height", "72px");
		}
	});

	test("hides links from assistive technology", async ({ page }) => {
		await openLab(page);
		for (const edge of await page.locator(".react-flow__edge").all()) {
			await expect(edge).toHaveAttribute("aria-hidden", "true");
		}
	});
});

test.describe("keyboard", () => {
	test("has one tab stop in the nodes, then the attribution, then the controls", async ({
		page,
	}) => {
		await openLab(page);
		await page.getByRole("button", { name: "Avant le graphe" }).focus();
		await page.keyboard.press("Tab");
		expect(await focusedId(page)).toBe(ids[0]);
		await page.keyboard.press("Tab");
		// The attribution link of the library is a second stop inside the graph.
		await expect(page.getByRole("link", { name: "React Flow attribution" })).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(page.getByRole("button", { name: "Zoom +" })).toBeFocused();
		await page.keyboard.press("Shift+Tab");
		await page.keyboard.press("Shift+Tab");
		expect(await focusedId(page)).toBe(ids[0]);
		await expect(page.locator('button[data-node-id][tabindex="0"]')).toHaveCount(1);
	});

	test("moves with the arrows, Home and End, and selects with Enter and Space", async ({
		page,
	}) => {
		await openLab(page);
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
		await page.keyboard.press("Space");
		await expect(first).toHaveAttribute("aria-pressed", "false");
		await page.keyboard.press("Enter");
		await page.keyboard.press("Escape");
		await expect(first).toHaveAttribute("aria-pressed", "false");
		await expect(first).toBeFocused();
	});

	test("leaves nothing of the library's keyboard handling", async ({ page }) => {
		await openLab(page);
		// No focusable wrapper or edge.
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

	test("shows the focused node when it was out of view", async ({ page }) => {
		await openLab(page, "?size=large");
		await graphNodes(page).first().focus();
		await page.keyboard.press("End");
		const last = layeredGraph().nodes.at(-1)!.id;
		await expect.poll(() => focusedId(page)).toBe(last);
		await expect(page.locator(`button[data-node-id="${last}"]`)).toBeInViewport({ ratio: 1 });
	});

	test("reaches an unmounted node when only visible nodes are rendered", async ({ page }) => {
		await openLab(page, "?size=large&cull=on");
		const { nodes } = layeredGraph();
		const last = nodes.at(-1)!.id;
		expect(await mountedIds(page)).not.toContain(last);
		await graphNodes(page).first().focus();
		await page.keyboard.press("End");
		await expect.poll(() => focusedId(page)).toBe(last);
	});
});

async function panAway(page: Page) {
	for (let i = 0; i < 12; i++)
		await page.getByRole("button", { name: "Déplacer à droite" }).click();
}

test.describe("focused node and rendering of visible nodes only", () => {
	test("keeps the focused node mounted when every node is rendered", async ({ page }) => {
		await openLab(page, "?size=large");
		const first = layeredGraph().nodes[0]!.id;
		await graphNodes(page).first().focus();
		await panAway(page);
		await expect(page.locator(`button[data-node-id="${first}"]`)).toHaveCount(1);
		await expect(page.locator('button[data-node-id][tabindex="0"]')).toHaveCount(1);
	});

	// Records the failure of the library option: if this starts to fail, revisit ADR 0007.
	test("loses it with `onlyRenderVisibleElements`", async ({ page }) => {
		await openLab(page, "?size=large&cull=on");
		await graphNodes(page).first().focus();
		await page.keyboard.press("Home");
		const first = layeredGraph().nodes[0]!.id;
		await expect.poll(() => focusedId(page)).toBe(first);
		await panAway(page);
		await expect(page.locator(`button[data-node-id="${first}"]`)).toHaveCount(0);
		// The graph then has no tab stop left.
		await expect(page.locator('button[data-node-id][tabindex="0"]')).toHaveCount(0);
	});
});

test.describe("zoom", () => {
	for (const size of ["", "?size=large"]) {
		test(`never goes under 0.4, Fit included ${size}`, async ({ page }) => {
			await openLab(page, size);
			for (let i = 0; i < 15; i++) await page.getByRole("button", { name: "Zoom −" }).click();
			await expect.poll(async () => (await viewport(page)).zoom).toBeCloseTo(0.4, 5);
			await graphNodes(page).first().focus();
			await page.keyboard.press("-");
			expect((await viewport(page)).zoom).toBeCloseTo(0.4, 5);
			// Trackpad pinch reaches the browser as a wheel event with Control.
			await page.locator(".react-flow__pane").hover();
			await page.keyboard.down("Control");
			await page.mouse.wheel(0, 2000);
			await page.keyboard.up("Control");
			expect((await viewport(page)).zoom).toBeGreaterThanOrEqual(0.4 - 1e-6);
			await page.getByRole("button", { name: "Ajuster" }).click();
			const floor = size ? 0.6 : 0.4;
			await expect
				.poll(async () => (await viewport(page)).zoom)
				.toBeGreaterThanOrEqual(floor - 1e-6);
		});
	}

	// Records a gap with the design: `fitView` centres the box of the requested nodes, which is far
	// taller than the pane at 0.6, so no entry point is left on screen. The real screen must
	// compute its own framing.
	test("`fitView` on a large graph does not frame the entry points", async ({ page }) => {
		await openLab(page, "?size=large");
		await page.getByRole("button", { name: "Ajuster" }).click();
		const entrypoints = layeredGraph()
			.nodes.filter((node) => node.entrypoint)
			.map((node) => node.id);
		const visible = await graphNodes(page).evaluateAll((buttons, entryIds) => {
			const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
			return buttons.filter((button) => {
				const box = button.getBoundingClientRect();
				const inside =
					box.bottom > pane.top &&
					box.top < pane.bottom &&
					box.right > pane.left &&
					box.left < pane.right;
				return inside && entryIds.includes((button as HTMLElement).dataset.nodeId!);
			}).length;
		}, entrypoints);
		expect(visible).toBe(0);
	});

	test("leaves the wheel to the page", async ({ page }) => {
		await openLab(page);
		const before = await viewport(page);
		await page.locator(".react-flow__pane").hover();
		await page.mouse.wheel(0, 200);
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
		expect(await viewport(page)).toEqual(before);
	});
});
