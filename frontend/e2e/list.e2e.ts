/** The list of a result, the detail of a node and the partial result warning, on a fake back. */
import { expect, type Page, test } from "@playwright/test";

import { announcement, expectBackCalls, heading, repoFor } from "./analysis-helpers.ts";
import { chooseLanguage, openHydrated, tab, watchConsole } from "./helpers.ts";

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

async function openResult(page: Page, scenario: string) {
	const repo = repoFor(scenario);
	await openHydrated(page, `/analyze?repo=${repo}`);
	await expect(heading(page)).toHaveText(repo);
	await tab(page, "Liste").click();
	return repo;
}

const list = (page: Page) => page.getByRole("region", { name: "Workflows" });
const groups = (page: Page) => list(page).locator("details");
const button = (page: Page, name: string) => list(page).getByRole("button", { name, exact: true });
const detail = (page: Page, name: string) =>
	page.getByRole("group", { name: `Détail du nœud : ${name}`, exact: true });

test("lists each workflow with its nested dependencies", async ({ page }) => {
	const messages = watchConsole(page);
	await openResult(page, "listed");
	await expect(groups(page)).toHaveCount(2);
	const ci = groups(page).first();
	await expect(ci).toHaveAttribute("open", "");
	await expect(ci.locator("summary")).toContainText("Continuous integration");
	await expect(ci.locator("summary")).toContainText("2 dépendances directes");
	// `ci` > local action > shared cache > back to the local action.
	const third = ci.locator("ul > li > ul > li > ul > li").first();
	await expect(third).toContainText("./.github/actions/setup");
	await expect(third).toContainText("Cycle : déjà présent plus haut");
	await expect(ci).toContainText("example-org/shared/gone@v1");
	await expect(ci).toContainText("Dépôt inaccessible");
	await expect(ci).toContainText("Illisible");
	await expect(ci).toContainText("Non analysé : profondeur maximale");
	expect(messages).toEqual([]);
});

test("a complete result has no warning", async ({ page }) => {
	await openResult(page, "ok");
	await expect(page.getByRole("heading", { name: "Résultat partiel" })).toHaveCount(0);
	await expect(button(page, "actions/checkout")).toBeVisible();
});

test("works with the keyboard: group, detail, Escape and link", async ({ page, request }) => {
	const messages = watchConsole(page);
	const repo = await openResult(page, "listed");
	const ci = groups(page).first();
	const summary = ci.locator("summary");

	await tab(page, "Liste").focus();
	await page.keyboard.press("Tab");
	await expect(summary).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(ci).not.toHaveAttribute("open");
	await page.keyboard.press("Space");
	await expect(ci).toHaveAttribute("open", "");

	await page.keyboard.press("Tab");
	const own = ci.getByRole("button", { name: "Détail du nœud : Continuous integration" });
	await expect(own).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(own).toHaveAttribute("aria-expanded", "true");
	const opened = detail(page, "Continuous integration");
	await expect(opened).toContainText("Point d'entrée");
	await expect(opened).toContainText("Appelé par :aucun");
	await expect(announcement(page)).toHaveText("Continuous integration sélectionné, analysé.");
	// The focus does not move on selection.
	await expect(own).toBeFocused();

	// The link of the detail comes next, then Escape goes back to the button.
	await page.keyboard.press("Tab");
	const link = page.getByRole("link", { name: "Ouvrir sur GitHub (nouvel onglet)" });
	await expect(link).toBeFocused();
	await expect(link).toHaveAttribute(
		"href",
		`https://github.com/${repo}/blob/0123456/.github/workflows/ci.yml`,
	);
	await expect(link).toHaveAttribute("rel", "noopener noreferrer");
	await page.keyboard.press("Escape");
	await expect(link).toHaveCount(0);
	await expect(own).toBeFocused();
	await expect(own).toHaveAttribute("aria-expanded", "false");

	await page.keyboard.press("Tab");
	const setup = ci.getByRole("button", { name: "./.github/actions/setup" }).first();
	await expect(setup).toBeFocused();
	await page.keyboard.press("Space");
	const local = detail(page, "./.github/actions/setup");
	await expect(local).toContainText("Fait partie d'un cycle");
	await expect(local).toContainText("Continuous integration (supposé)");
	await page.keyboard.press("Space");
	await expect(local).toHaveCount(0);
	await expectBackCalls(request, repo, 1);
	expect(messages).toEqual([]);
});

test("opens one detail at a time and keeps it in the other language", async ({ page, request }) => {
	const repo = await openResult(page, "listed");
	await button(page, "example-org/shared/broken@v1").click();
	await button(page, "example-org/shared/gone@v1").click();
	await expect(detail(page, "example-org/shared/broken@v1")).toHaveCount(0);
	// The star of the trail follows the open occurrence, and only it.
	await expect(list(page).locator("[data-beacon=star]")).toHaveCount(1);
	const gone = detail(page, "example-org/shared/gone@v1");
	await expect(gone).toContainText("Non analysé : dépôt inaccessible (inexistant ou privé).");
	// Its address is not a page of GitHub.
	await expect(gone.getByRole("link")).toHaveCount(0);

	await groups(page).nth(1).locator("summary").click();
	await chooseLanguage(page, "English");
	await expect(page.getByRole("group", { name: /^Node details/ })).toContainText(
		"Not analyzed: repository not accessible",
	);
	await expect(groups(page).nth(1)).not.toHaveAttribute("open");
	await expectBackCalls(request, repo, 1);
});

test("says why a result is partial, when to retry, and that links are missing", async ({
	page,
}) => {
	const messages = watchConsole(page);
	await openResult(page, "cut");
	const main = page.getByRole("main");
	await expect(page.getByRole("heading", { name: "Résultat partiel" })).toBeVisible();
	await expect(
		main.getByRole("listitem").filter({ hasText: /^Quota GitHub atteint$/ }),
	).toHaveCount(1);
	await expect(main).toContainText(/Omis, sans nœud : au moins 1\s001 éléments/);
	await expect(main).toContainText(
		/1\s006 éléments n'ont pas été analysés et d'autres peuvent manquer\./,
	);
	await expect(main).toContainText("Nouvelle analyse possible après 16:31.");
	await expect(main).toContainText("2 workflows affichés sur 3");

	await button(page, "example-org/shared/gone@v1").click();
	await expect(detail(page, "example-org/shared/gone@v1")).toContainText(
		"D'autres liens peuvent manquer.",
	);
	await chooseLanguage(page, "English");
	await expect(main).toContainText(/You can run a new analysis after 4:31\sPM\./);
	await expect(main).toContainText("1,006 items were not analyzed");
	expect(messages).toEqual([]);
});

test("fits 320 px with an open detail, in both languages", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await openResult(page, "cut");
	await button(page, "example-org/shared/.github/workflows/build.yml@v1").click();
	const noOverflow = async () =>
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	await noOverflow();
	for (const target of await list(page).locator("summary, button").all()) {
		expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(24);
	}
	await chooseLanguage(page, "English");
	await noOverflow();
});
