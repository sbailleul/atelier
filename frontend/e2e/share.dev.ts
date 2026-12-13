/** Sharing on the development server: React warnings (focus, strict mode, hydration). */
import { expect, test } from "@playwright/test";

import { heading, repoFor } from "./analysis-helpers.ts";
import { openHydrated, watchConsole } from "./helpers.ts";

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

for (const scenario of ["share", "share-partial", "share-error", "share-expired"]) {
	test(`the panel (${scenario}) renders, creates and fails without a warning`, async ({ page }) => {
		const messages = watchConsole(page);
		const repo = repoFor(scenario);
		await openHydrated(page, `/analyze?repo=${repo}`);
		await expect(heading(page)).toHaveText(repo);
		await page.getByRole("button", { name: "Partager", exact: true }).click();
		await page.getByRole("button", { name: "Créer le lien" }).click();
		// Answered: the creation is over, whatever the answer.
		await expect(page.getByRole("button", { name: "Créer le lien" })).toHaveCount(0);
		await expect(page.getByRole("button", { name: "Création du lien…" })).toHaveCount(0);
		expect(messages).toEqual([]);
	});
}
