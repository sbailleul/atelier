/**
 * Measurements at 300 nodes and 1 000 links on the production build: `pnpm perf`.
 * Thresholds are written in docs/veille. Nothing is asserted: the tables are the result.
 * A slow device is simulated by slowing the processor of headless Chromium; that is not a phone.
 */
import { type Browser, type CDPSession, devices, expect, test } from "@playwright/test";

import { graphNodes } from "./helpers.ts";

const { defaultBrowserType: _ignored, ...phone } = devices["Pixel 7"];
const profiles = {
	"desktop, CPU x1": { context: devices["Desktop Chrome"], cpu: 1 },
	"phone viewport, CPU x4": { context: phone, cpu: 4 },
};

test.describe.configure({ mode: "serial" });
test.setTimeout(15 * 60_000);

async function open(browser: Browser, baseURL: string, name: keyof typeof profiles, query: string) {
	const { context: options, cpu } = profiles[name];
	const context = await browser.newContext({ ...options, baseURL });
	const page = await context.newPage();
	const session = await context.newCDPSession(page);
	await session.send("Emulation.setCPUThrottlingRate", { rate: cpu });
	await page.goto(`/lab/graph${query}`);
	await expect(graphNodes(page).first()).toBeVisible({ timeout: 5 * 60_000 });
	return { context, page, session };
}

const quantile = (values: number[], q: number) => {
	const sorted = values.toSorted((a, b) => a - b);
	return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0);
};

test("layout and first display", async ({ browser, baseURL }) => {
	const rows = [];
	for (const [size, runs] of [
		["large", 5],
		["dense", 3],
	] as const) {
		for (const name of ["desktop, CPU x1", "phone viewport, CPU x4"] as const) {
			const layout: number[] = [];
			const ready: number[] = [];
			for (let run = 0; run < runs; run++) {
				const { context, page } = await open(browser, baseURL!, name, `?size=${size}`);
				const timing = await page.evaluate(() => ({
					layout: performance.getEntriesByName("graph-layout")[0]!.duration,
					ready: performance.now(),
				}));
				layout.push(timing.layout);
				ready.push(timing.ready);
				await context.close();
			}
			rows.push({
				document: size,
				profile: name,
				runs,
				"layout median (ms)": quantile(layout, 0.5),
				"layout max (ms)": quantile(layout, 1),
				"first node visible, median (ms)": quantile(ready, 0.5),
			});
		}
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

test("pan, zoom and keyboard", async ({ browser, baseURL }) => {
	const rows = [];
	for (const name of ["desktop, CPU x1", "phone viewport, CPU x4"] as const) {
		for (const cull of ["", "&cull=on"]) {
			const { context, page, session } = await open(browser, baseURL!, name, `?size=large${cull}`);
			// Most nodes on screen: the minimum zoom of the design.
			for (let i = 0; i < 8; i++) await page.getByRole("button", { name: "Zoom −" }).click();
			const box = (await page.locator(".react-flow__pane").boundingBox())!;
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
							{ x: x - 30, y: y + 150 - 300 * wave(p) },
							{ x: x + 30, y: y + 150 - 300 * wave(p) },
						]);
						return;
					}
					await mouse("mousePressed", y + 200);
					await paced(120, (step) => mouse("mouseMoved", y + 200 - 400 * wave((step + 1) / 120)));
					await mouse("mouseReleased", y + 200);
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
				await page.evaluate(() => {
					const frames: number[] = [];
					let last = 0;
					const tick = (time: number) => {
						if (last) frames.push(time - last);
						last = time;
						(window as unknown as { raf: number }).raf = requestAnimationFrame(tick);
					};
					Object.assign(window, { frames, raf: requestAnimationFrame(tick) });
				});
				const before = await page.locator(".react-flow__viewport").getAttribute("style");
				let moved = false;
				const watch = setTimeout(async () => {
					moved = (await page.locator(".react-flow__viewport").getAttribute("style")) !== before;
				}, 900);
				await run();
				clearTimeout(watch);
				const frames = await page.evaluate(() => {
					const w = window as unknown as { raf: number; frames: number[] };
					cancelAnimationFrame(w.raf);
					return w.frames;
				});
				rows.push({
					profile: name,
					rendered: cull ? "visible only" : "all",
					action: gesture,
					"nodes in DOM": await graphNodes(page).count(),
					"frame median (ms)": quantile(frames, 0.5),
					"frame p95 (ms)": quantile(frames, 0.95),
					"frame max (ms)": quantile(frames, 1),
					moved,
				});
			}

			// Keydown to the node being focused and painted.
			await graphNodes(page).first().focus();
			await page.evaluate(() => {
				const latencies: number[] = [];
				let pressed = 0;
				addEventListener("keydown", () => (pressed = performance.now()), { capture: true });
				addEventListener("focusin", () => {
					requestAnimationFrame(() =>
						setTimeout(() => latencies.push(performance.now() - pressed)),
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
				() => (window as unknown as { latencies: number[] }).latencies,
			);
			rows.push({
				profile: name,
				rendered: cull ? "visible only" : "all",
				action: `keyboard (${latencies.length} moves)`,
				"nodes in DOM": await graphNodes(page).count(),
				"frame median (ms)": quantile(latencies, 0.5),
				"frame p95 (ms)": quantile(latencies, 0.95),
				"frame max (ms)": quantile(latencies, 1),
				moved: true,
			});
			await context.close();
		}
	}
	console.table(rows);
});
