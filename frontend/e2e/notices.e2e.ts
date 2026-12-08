/**
 * Licence conditions of `elkjs` (ADR 0007, issue #9), on the production build: served notices, a
 * link to them on every screen, and the engine unmodified in a file of its own.
 */
import { readdirSync, readFileSync } from "node:fs";

import { expect, type Page, test } from "@playwright/test";

import { heading, repoFor } from "./analysis-helpers.ts";
import { chooseLanguage, openHydrated } from "./helpers.ts";

const root = new URL("..", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const text = (path: string) => read(path).toString("utf8");

const filesUnder = (path: string) =>
	readdirSync(new URL(path, root), { recursive: true, encoding: "utf8" })
		.filter((file) => /\.(js|mjs)$/.test(file))
		.map((file) => `${path}/${file}`);

const version = (JSON.parse(text("package.json")) as { dependencies: { elkjs: string } })
	.dependencies.elkjs;

const link = (page: Page, name = "Licences tierces (en anglais, nouvel onglet)") =>
	page.getByRole("contentinfo").getByRole("link", { name });

test.use({ locale: "fr-FR" });

test("pins the exact version", () => {
	expect(version).toMatch(/^\d+\.\d+\.\d+$/);
	expect(JSON.parse(text("node_modules/elkjs/package.json"))).toMatchObject({ version });
});

test("serves the notices of the version it serves", async ({ request }) => {
	const response = await request.get("/third-party-notices.txt");
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toContain("text/plain");
	const notices = (await response.body()).toString("utf8");
	expect(notices).toContain(`elkjs ${version}\n`);
	// Other third-party components are served too: the file does not claim to list them.
	expect(notices).toContain("It does not list all the third-party components");
	expect(notices).not.toContain("serves the following component");
	expect(notices).toContain("distributed here under the EPL-2.0, not under the GPL");
	expect(notices).toContain("Copyright (c) 2017 Kiel University and others.");
	expect(notices).toContain('provided on an "AS IS" basis');
	expect(notices).toContain(`https://github.com/kieler/elkjs/tree/${version}\n`);
	expect(notices).toContain(`https://github.com/eclipse-elk/elk/tree/v${version}\n`);
	// The whole licence, as the package ships it.
	const licence = text("node_modules/elkjs/LICENSE.md");
	expect(licence).toContain("Eclipse Public License - v 2.0");
	expect(notices.endsWith(licence)).toBe(true);
});

test("serves the engine unmodified, in a file of its own", async ({ page, request }) => {
	const engine = page.waitForRequest(/\/assets\/elk-worker/);
	await openHydrated(page, `/analyse?repo=${repoFor("small")}`);
	const served = await request.get((await engine).url());
	expect((await served.body()).equals(read("node_modules/elkjs/lib/elk-worker.min.js"))).toBe(true);
});

/** Names of the files that contain `marker`. */
const holding = (files: string[], marker: string) =>
	files.filter((file) => text(file).includes(marker)).map((file) => file.split("/").at(-1));

test("keeps the engine and the library out of the other bundles", () => {
	const client = filesUnder("dist/client");
	expect(holding(client, "org.eclipse.elk")).toEqual([expect.stringMatching(/^elk-worker/)]);
	// No other file of the package either, such as its API.
	expect(holding(client, "Kiel University")).toEqual([]);
	expect(holding(client, "react-flow__")).toEqual([expect.stringMatching(/^graph-canvas/)]);

	const server = filesUnder("dist/server");
	expect(server.length).toBeGreaterThan(0);
	expect(holding(server, "org.eclipse.elk")).toEqual([]);
	expect(holding(server, "react-flow__")).toEqual([]);
});

test("links to them from every screen, translated, without losing the page", async ({ page }) => {
	for (const path of ["/", "/nowhere", "/analyse", `/analyse?repo=${repoFor("missing")}`]) {
		await openHydrated(page, path);
		await expect(link(page)).toHaveAttribute("href", "/third-party-notices.txt");
		await expect(link(page)).toHaveAttribute("hreflang", "en");
		await expect(link(page)).toHaveAttribute("target", "_blank");
		expect((await link(page).boundingBox())!.height).toBeGreaterThanOrEqual(24);
	}
	const repo = repoFor("small");
	await openHydrated(page, `/analyse?repo=${repo}`);
	await expect(heading(page)).toHaveText(repo);
	await expect(page.locator("button[data-node-id]").first()).toBeVisible();

	// The last stop of the keyboard.
	await link(page).focus();
	await page.keyboard.press("Tab");
	await expect(link(page)).not.toBeFocused();
	await page.keyboard.press("Shift+Tab");
	const opened = page.context().waitForEvent("page");
	await page.keyboard.press("Enter");
	await expect(await opened).toHaveURL(/\/third-party-notices\.txt$/);
	await expect(heading(page)).toHaveText(repo);

	await chooseLanguage(page, "English");
	await expect(link(page, "Third-party notices (new tab)")).toBeVisible();
});
