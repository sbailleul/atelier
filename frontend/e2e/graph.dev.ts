/** React only reports its warnings in development: exercise the graph and the engine there. */
import { expect, test } from "@playwright/test";

import { chooseLanguage, graphNodes, openGraph, tab, watchConsole } from "./helpers.ts";

test.use({ locale: "fr-FR" });

for (const scenario of ["listed", "large"]) {
	test(`no warning nor error around the graph of ${scenario}`, async ({ page }) => {
		const messages = watchConsole(page);
		await openGraph(page, scenario);
		await graphNodes(page).first().focus();
		await page.keyboard.press("End");
		await page.keyboard.press("Enter");
		for (const name of ["Zoom +", "Zoom −", "Ajuster", "Déplacer à gauche"]) {
			await page.getByRole("button", { name }).click();
		}
		await page.getByRole("button", { name: "Voir dans la liste" }).click();
		await expect(tab(page, "Liste")).toHaveAttribute("aria-selected", "true");
		await chooseLanguage(page, "English");
		await tab(page, "Graph").click();
		await expect(page.getByRole("button", { name: "Fit" })).toBeVisible();
		expect(messages).toEqual([]);
	});
}
