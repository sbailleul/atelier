/** Page of a snapshot on the development server: React warnings, and no contact configured. */
import { expect, test } from "@playwright/test";

import { heading, snapshotIdFor, snapshotRepo } from "./analysis-helpers.ts";
import { openHydrated, watchConsole } from "./helpers.ts";

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

for (const scenario of ["0001", "0002", "0003", "0004", "0005", "0007"]) {
	test(`a snapshot (${scenario}) renders and hydrates without a warning`, async ({ page }) => {
		const messages = watchConsole(page);
		const id = snapshotIdFor(scenario);
		await openHydrated(page, `/s/${id}`);
		await expect(heading(page)).not.toHaveText("Chargement de l'instantané");
		if (scenario <= "0003") await expect(heading(page)).toHaveText(snapshotRepo(id));
		expect(messages).toEqual([]);
	});
}

test("without a configured address, no removal contact is shown", async ({ page }) => {
	const id = snapshotIdFor("0001");
	await openHydrated(page, `/s/${id}`);
	await expect(heading(page)).toHaveText(snapshotRepo(id));
	await expect(page.getByRole("heading", { level: 2, name: "Instantané" })).toBeVisible();
	await expect(page.getByRole("link", { name: /retrait/i })).toHaveCount(0);
	await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
});
