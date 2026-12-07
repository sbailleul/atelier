import { expect, type Page } from "@playwright/test";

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

export const graphNodes = (page: Page) => page.locator("button[data-node-id]");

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

export async function openLab(page: Page, search = "") {
	await page.goto(`/lab/graph${search}`);
	await expect(graphNodes(page).first()).toBeVisible({ timeout: 60_000 });
}
