/**
 * Measurements at 300 nodes and 1 000 links on the production build: `pnpm perf`.
 * Results are written in docs/veille. Nothing is asserted: the tables are the result.
 * A slow device is simulated by slowing the processor of headless Chromium; that is not a phone, and
 * the slowing does not apply to Web Workers, hence the extra measure on the main thread.
 * With `SHOTS=<directory>`, also takes a capture of each framing, to judge readability.
 */
import { type Browser, type CDPSession, devices, expect, type Page, test } from "@playwright/test";

import { toElkGraph } from "../src/graph/layout.ts";
import { denseGraph, layeredGraph } from "../src/graph/synthetic-graph.ts";
import { repoFor } from "./analysis-helpers.ts";
import { graphNodes } from "./helpers.ts";

const { defaultBrowserType: _ignored, ...phone } = devices["Pixel 7"];
const profiles = {
	"desktop, CPU x1": { context: devices["Desktop Chrome"], cpu: 1 },
	"phone viewport, CPU x4": { context: phone, cpu: 4 },
};
type Profile = keyof typeof profiles;
const names = Object.keys(profiles) as Profile[];
const documents = [
	["large", 5],
	["dense", 3],
] as const;

test.describe.configure({ mode: "serial" });
test.setTimeout(15 * 60_000);

async function newPage(browser: Browser, baseURL: string, name: Profile) {
	const { context: options, cpu } = profiles[name];
	const context = await browser.newContext({ ...options, baseURL, locale: "en-US" });
	const page = await context.newPage();
	const session = await context.newCDPSession(page);
	await session.send("Emulation.setCPUThrottlingRate", { rate: cpu });
	return { context, page, session };
}

async function open(browser: Browser, baseURL: string, name: Profile, scenario: string) {
	const opened = await newPage(browser, baseURL, name);
	await opened.page.goto(`/analyse?repo=${repoFor(scenario)}`);
	await expect(graphNodes(opened.page).first()).toBeVisible({ timeout: 5 * 60_000 });
	return opened;
}

const quantile = (values: number[], q: number) => {
	const sorted = values.toSorted((a, b) => a - b);
	return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0);
};

test("layout and first display", async ({ browser, baseURL }) => {
	const rows = [];
	for (const [document, runs] of documents) {
		for (const name of names) {
			const layout: number[] = [];
			const shown: number[] = [];
			const blocked: number[] = [];
			for (let run = 0; run < runs; run++) {
				const { context, page } = await newPage(browser, baseURL!, name);
				await page.addInitScript(() => {
					const tasks: { start: number; duration: number }[] = [];
					Object.assign(window, { tasks });
					new PerformanceObserver((list) => {
						for (const { startTime, duration } of list.getEntries()) {
							tasks.push({ start: startTime, duration });
						}
					}).observe({ type: "longtask", buffered: true });
				});
				await page.goto(`/analyse?repo=${repoFor(document)}`);
				await expect(graphNodes(page).first()).toBeVisible({ timeout: 5 * 60_000 });
				const timing = await page.evaluate(() => {
					const measure = performance.getEntriesByName("graph-layout")[0]!;
					const end = measure.startTime + measure.duration;
					const { tasks } = window as unknown as {
						tasks: { start: number; duration: number }[];
					};
					// Longest task of the main thread while the worker was computing.
					const during = tasks.filter((t) => t.start >= measure.startTime && t.start < end);
					return {
						layout: measure.duration,
						shown: performance.now(),
						blocked: Math.max(0, ...during.map((t) => t.duration)),
					};
				});
				layout.push(timing.layout);
				shown.push(timing.shown);
				blocked.push(timing.blocked);
				await context.close();
			}
			rows.push({
				document,
				profile: name,
				runs,
				"layout in worker, median (ms)": quantile(layout, 0.5),
				max: quantile(layout, 1),
				"graph visible, median (ms)": quantile(shown, 0.5),
				"longest main task during layout (ms)": quantile(blocked, 1),
			});
		}
	}
	console.table(rows);
});

/** The engine alone on the main thread, comparable with the figures of ADR 0007. */
test("engine on the main thread", async ({ browser, baseURL }) => {
	const rows = [];
	for (const [document, runs] of documents) {
		const input = toElkGraph(document === "large" ? layeredGraph() : denseGraph());
		for (const name of names) {
			const durations: number[] = [];
			for (let run = 0; run < runs; run++) {
				const { context, page } = await newPage(browser, baseURL!, name);
				await page.goto("/");
				await page.addScriptTag({ path: "node_modules/elkjs/lib/elk.bundled.js" });
				durations.push(
					await page.evaluate(async (graph) => {
						const { ELK } = window as unknown as {
							ELK: new () => { layout: (g: unknown) => Promise<unknown> };
						};
						const elk = new ELK();
						const start = performance.now();
						await elk.layout(graph);
						return performance.now() - start;
					}, input),
				);
				await context.close();
			}
			rows.push({ document, profile: name, "median (ms)": quantile(durations, 0.5) });
		}
	}
	console.table(rows);
});

/** Time from a click on the list tab to the next frame. */
const showList = (page: Page) =>
	page.evaluate(async () => {
		const [, list] = document.querySelectorAll<HTMLElement>('[role="tab"]');
		const computing = document.querySelector('[aria-busy="true"]') !== null;
		const start = performance.now();
		list!.click();
		await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
		return { computing, ms: Math.round(performance.now() - start) };
	});

/** The same click during the layout and once it is done: the difference is what the layout costs. */
test("tabs during the layout", async ({ browser, baseURL }) => {
	const rows = [];
	for (const name of names) {
		const { context, page } = await newPage(browser, baseURL!, name);
		await page.goto(`/analyse?repo=${repoFor("dense")}`);
		await expect(page.getByRole("tab", { name: "List" })).toBeVisible();
		rows.push({ profile: name, ...(await showList(page)) });
		await context.close();
		const ready = await open(browser, baseURL!, name, "dense");
		rows.push({ profile: name, ...(await showList(ready.page)) });
		await ready.context.close();
	}
	console.table(rows);
});

/** Sends input at 60 Hz without waiting for the page, as a hand does. */
async function paced(steps: number, send: (step: number) => Promise<unknown>) {
	const pending = [];
	for (let step = 0; step < steps; step++) {
		pending.push(send(step));
		await new Promise((resolve) => setTimeout(resolve, 16));
	}
	await Promise.all(pending);
}

type Point = { x: number; y: number };

/** 0 to 1 and back, as the progress goes from 0 to 1. */
const wave = (progress: number) => 1 - Math.abs(2 * progress - 1);

async function touches(session: CDPSession, steps: number, fingers: (progress: number) => Point[]) {
	const at = (progress: number) => fingers(progress).map((point, id) => ({ ...point, id }));
	await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
	await paced(steps, (step) =>
		session.send("Input.dispatchTouchEvent", {
			type: "touchMove",
			touchPoints: at((step + 1) / steps),
		}),
	);
	await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function frames(page: Page, run: () => Promise<void>) {
	await page.evaluate(() => {
		const intervals: number[] = [];
		let last = 0;
		const viewport = document.querySelector(".react-flow__viewport")!;
		const initial = viewport.getAttribute("style");
		const state = { moved: false };
		const tick = (time: number) => {
			state.moved ||= viewport.getAttribute("style") !== initial;
			if (last) intervals.push(time - last);
			last = time;
			(window as unknown as { raf: number }).raf = requestAnimationFrame(tick);
		};
		Object.assign(window, { intervals, state, raf: requestAnimationFrame(tick) });
	});
	await run();
	return page.evaluate(() => {
		const w = window as unknown as {
			raf: number;
			intervals: number[];
			state: { moved: boolean };
		};
		cancelAnimationFrame(w.raf);
		return { intervals: w.intervals, moved: w.state.moved };
	});
}

test("pan, zoom and keyboard", async ({ browser, baseURL }) => {
	const rows = [];
	for (const [document] of documents) {
		for (const name of names) {
			const { context, page, session } = await open(browser, baseURL!, name, document);
			// Most nodes on screen: the minimum zoom of the design.
			for (let i = 0; i < 8; i++) await page.getByRole("button", { name: "Zoom out" }).click();
			const pane = page.locator(".react-flow__pane");
			await pane.evaluate((element) => element.scrollIntoView({ block: "center" }));
			const box = (await pane.boundingBox())!;
			const x = box.x + box.width / 2;
			const y = box.y + box.height / 2;
			const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", py: number) =>
				session.send("Input.dispatchMouseEvent", {
					type,
					x,
					y: py,
					button: "left",
					buttons: type === "mouseReleased" ? 0 : 1,
					clickCount: 1,
				});
			const isPhone = name.startsWith("phone");
			// Two seconds each: down then back up for the pan, in then out for the zoom.
			const gestures = {
				pan: async () => {
					if (isPhone) {
						await touches(session, 120, (p) => [
							{ x: x - 30, y: y + 100 - 200 * wave(p) },
							{ x: x + 30, y: y + 100 - 200 * wave(p) },
						]);
						return;
					}
					await mouse("mousePressed", y + 150);
					await paced(120, (step) => mouse("mouseMoved", y + 150 - 300 * wave((step + 1) / 120)));
					await mouse("mouseReleased", y + 150);
				},
				zoom: async () => {
					if (isPhone) {
						await touches(session, 120, (p) => [
							{ x: x - 30 - 100 * wave(p), y },
							{ x: x + 30 + 100 * wave(p), y },
						]);
						return;
					}
					await paced(120, (step) =>
						session.send("Input.dispatchMouseEvent", {
							type: "mouseWheel",
							x,
							y,
							deltaX: 0,
							deltaY: step < 60 ? -4 : 4,
							modifiers: 2,
						}),
					);
				},
			};
			for (const [gesture, run] of Object.entries(gestures)) {
				const { intervals, moved } = await frames(page, run);
				rows.push({
					document,
					profile: name,
					action: gesture,
					"median (ms)": quantile(intervals, 0.5),
					"p95 (ms)": quantile(intervals, 0.95),
					"max (ms)": quantile(intervals, 1),
					moved,
				});
			}

			// Keydown to the node being focused and painted.
			await graphNodes(page).first().focus();
			await page.evaluate(() => {
				const latencies: { key: string; ms: number }[] = [];
				let pressed = 0;
				let key = "";
				addEventListener(
					"keydown",
					(event) => {
						key = event.key;
						pressed = performance.now();
					},
					{ capture: true },
				);
				addEventListener("focusin", () => {
					requestAnimationFrame(() =>
						setTimeout(() => latencies.push({ key, ms: performance.now() - pressed })),
					);
				});
				Object.assign(window, { latencies });
			});
			for (let i = 0; i < 10; i++) {
				for (const key of ["End", "Home", "ArrowRight", "ArrowDown"]) {
					await page.keyboard.press(key);
					await page.waitForTimeout(100);
				}
			}
			const latencies = await page.evaluate(
				() => (window as unknown as { latencies: { key: string; ms: number }[] }).latencies,
			);
			for (const key of ["all", "End", "Home", "ArrowRight", "ArrowDown"]) {
				const ms = latencies.filter((l) => key === "all" || l.key === key).map((l) => l.ms);
				rows.push({
					document,
					profile: name,
					action: `keyboard ${key} (${ms.length} moves)`,
					"median (ms)": quantile(ms, 0.5),
					"p95 (ms)": quantile(ms, 0.95),
					"max (ms)": quantile(ms, 1),
					moved: ms.length > 0,
				});
			}
			await context.close();
		}
	}
	console.table(rows);
});

/**
 * A mouse jumping from node to node, then a pan while one node is selected, which keeps its links
 * out and the others faded. Reads nothing of the highlight but its count: it also runs without it.
 */
test("hover and selection", async ({ browser, baseURL }) => {
	const rows = [];
	for (const [document] of documents) {
		for (const name of names) {
			const { context, page, session } = await open(browser, baseURL!, name, document);
			for (let i = 0; i < 8; i++) await page.getByRole("button", { name: "Zoom out" }).click();
			const pane = page.locator(".react-flow__pane");
			await pane.evaluate((element) => element.scrollIntoView({ block: "center" }));
			const targets = await graphNodes(page).evaluateAll((buttons) =>
				buttons
					.map((node) => {
						const box = node.getBoundingClientRect();
						const x = box.x + box.width / 2;
						const y = box.y + box.height / 2;
						const hit = window.document.elementFromPoint(x, y);
						return node.contains(hit) ? { x, y } : undefined;
					})
					.filter((point) => point !== undefined),
			);
			await page.evaluate(() => {
				const latencies: number[] = [];
				addEventListener(
					"pointermove",
					() => {
						const start = performance.now();
						requestAnimationFrame(() =>
							setTimeout(() => latencies.push(performance.now() - start)),
						);
					},
					{ capture: true },
				);
				Object.assign(window, { latencies });
			});
			const painted = () =>
				page.evaluate(
					() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
				);
			await session.send("Performance.enable");
			const busy = async () => {
				const { metrics } = await session.send("Performance.getMetrics");
				return metrics.find((metric) => metric.name === "TaskDuration")!.value * 1000;
			};
			const moves = 60;
			let links = 0;
			const before = await busy();
			for (let i = 0; i < moves; i++) {
				const { x, y } = targets[i % targets.length]!;
				await page.mouse.move(x, y);
				await painted();
				links = Math.max(links, await page.locator("[data-linked]").count());
			}
			const task = (await busy()) - before;
			const latencies = await page.evaluate(
				() => (window as unknown as { latencies: number[] }).latencies,
			);
			rows.push({
				document,
				profile: name,
				action: `hover (${latencies.length} moves, ${targets.length} nodes)`,
				"median (ms)": quantile(latencies, 0.5),
				"p95 (ms)": quantile(latencies, 0.95),
				"max (ms)": quantile(latencies, 1),
				"main thread per move (ms)": Math.round(task / moves),
				"most links out": links,
			});

			// The mouse path only: a phone pans with two fingers, measured above without selection.
			if (!name.startsWith("phone")) {
				const { x, y } = targets[0]!;
				await page.mouse.click(x, y);
				const box = (await pane.boundingBox())!;
				const px = box.x + 4;
				const py = box.y + box.height / 2;
				const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", to: number) =>
					session.send("Input.dispatchMouseEvent", {
						type,
						x: px,
						y: to,
						button: "left",
						buttons: type === "mouseReleased" ? 0 : 1,
						clickCount: 1,
					});
				await page.mouse.move(px, py);
				const { intervals, moved } = await frames(page, async () => {
					await mouse("mousePressed", py + 150);
					await paced(120, (step) => mouse("mouseMoved", py + 150 - 300 * wave((step + 1) / 120)));
					await mouse("mouseReleased", py + 150);
				});
				expect(moved).toBe(true);
				rows.push({
					document,
					profile: name,
					action: "pan with a selection",
					"median (ms)": quantile(intervals, 0.5),
					"p95 (ms)": quantile(intervals, 0.95),
					"max (ms)": quantile(intervals, 1),
					"most links out": await page.locator("[data-linked]").count(),
				});
			}
			await context.close();
		}
	}
	console.table(rows);
});

test("framing", async ({ browser, baseURL }) => {
	const directory = process.env.SHOTS;
	const rows = [];
	for (const scenario of ["listed", "large", "dense"]) {
		for (const name of names) {
			const { context, page } = await open(browser, baseURL!, name, scenario);
			rows.push({
				document: scenario,
				profile: name,
				...(await page.evaluate(() => {
					const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
					const boxes = [...document.querySelectorAll("button[data-node-id]")].map((node) =>
						node.getBoundingClientRect(),
					);
					const whole = boxes.filter(
						(box) =>
							box.left >= pane.left &&
							box.right <= pane.right &&
							box.top >= pane.top &&
							box.bottom <= pane.bottom,
					);
					const viewport = document.querySelector(".react-flow__viewport")!;
					const zoom = new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a;
					const span = (low: number[], high: number[]) =>
						Math.round((Math.max(...high) - Math.min(...low)) / zoom);
					return {
						zoom: Number(zoom.toFixed(2)),
						"nodes entirely visible": whole.length,
						"drawing (px at zoom 1)": `${span(
							boxes.map((b) => b.left),
							boxes.map((b) => b.right),
						)} x ${span(
							boxes.map((b) => b.top),
							boxes.map((b) => b.bottom),
						)}`,
						"tallest node (px at zoom 1)": Math.round(
							Math.max(...boxes.map((b) => b.height)) / zoom,
						),
					};
				})),
			});
			if (directory) {
				const frame = page.getByRole("group", { name: /^Dependency graph/ });
				const slug = `${scenario}-${name.split(" ")[0]!.replace(",", "")}`;
				await frame.screenshot({ path: `${directory}/${slug}.png` });
			}
			await context.close();
		}
	}
	console.table(rows);
});
