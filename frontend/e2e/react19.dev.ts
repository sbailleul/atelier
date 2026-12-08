/** React only reports its warnings in development: exercise the graph there. */
import { expect, test } from "@playwright/test";

import { graphNodes, openLab, watchConsole } from "./helpers.ts";

for (const search of ["", "?size=large", "?size=large&cull=on"]) {
	test(`no warning nor error in development ${search}`, async ({ page }) => {
		const messages = watchConsole(page);
		await openLab(page, search);
		await graphNodes(page).first().focus();
		await page.keyboard.press("End");
		await page.keyboard.press("Enter");
		for (const name of ["Zoom +", "Zoom −", "Ajuster", "Déplacer à gauche"]) {
			await page.getByRole("button", { name }).click();
		}
		await expect(page.getByRole("main").getByRole("status")).toContainText("Sélection");
		expect(messages).toEqual([]);
	});
}
