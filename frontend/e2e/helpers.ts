import { expect, type Page } from "@playwright/test";

import { heading, repoFor } from "./analysis-helpers.ts";

/** Collects console errors and warnings, and uncaught errors, from the first byte on. */
export function watchConsole(page: Page): string[] {
	const messages: string[] = [];
	page.on("console", (message) => {
		if (message.type() === "error" || message.type() === "warning") {
			messages.push(`${message.type()}: ${message.text()}`);
		}
	});
	page.on("pageerror", (error) => messages.push(`pageerror: ${error.message}`));
	return messages;
}

/** A server rendered button ignores clicks until React has attached its handlers. */
export async function openHydrated(page: Page, path: string) {
	await page.goto(path);
	const button = page.getByRole("button", { name: "English" });
	await expect
		.poll(() => button.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps"))))
		.toBe(true);
}

export const chooseLanguage = (page: Page, name: string) =>
	page.getByRole("button", { name }).click();

export const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

export const graphNodes = (page: Page) => page.locator("button[data-node-id]");

export const graphNode = (page: Page, id: string) => page.locator(`button[data-node-id="${id}"]`);

export const mountedIds = (page: Page) =>
	graphNodes(page).evaluateAll((buttons) => buttons.map((b) => (b as HTMLElement).dataset.nodeId));

export const focusedId = (page: Page) =>
	page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.nodeId);

export async function viewport(page: Page): Promise<{ x: number; y: number; zoom: number }> {
	return page.locator(".react-flow__viewport").evaluate((element) => {
		const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
		return { x: matrix.e, y: matrix.f, zoom: matrix.a };
	});
}

/** The ids of the links that stand out, sorted. */
export const linkedEdges = (page: Page) =>
	page.locator(".react-flow__edge").evaluateAll((edges) =>
		edges
			.filter((edge) => edge.querySelector("[data-linked]"))
			.map((edge) => edge.getAttribute("data-id"))
			.toSorted(),
	);

/** Opens the result of a scenario of the fake back, and waits for its graph. */
export async function openGraph(page: Page, scenario: string) {
	const repo = repoFor(scenario);
	await openHydrated(page, `/analyze?repo=${repo}`);
	await expect(heading(page)).toHaveText(repo);
	await expect(graphNodes(page).first()).toBeAttached({ timeout: 60_000 });
	return repo;
}
