/** Hydration mismatches are only detailed in development. */
import { expect, test } from "@playwright/test";

import { chooseLanguage, openHydrated, watchConsole } from "./helpers.ts";

for (const [locale, lang, other] of [
	["fr-FR", "fr", "English"],
	["en-US", "en", "Français"],
] as const) {
	test.describe(`browser in ${locale}`, () => {
		test.use({ locale });

		test(`no warning nor error around the ${lang} page`, async ({ page }) => {
			const messages = watchConsole(page);
			await openHydrated(page, "/");
			await expect(page.locator("html")).toHaveAttribute("lang", lang);
			await chooseLanguage(page, other);
			await expect(page.locator("html")).not.toHaveAttribute("lang", lang);
			await page.reload();
			await expect(page.locator("html")).not.toHaveAttribute("lang", lang);
			expect(messages).toEqual([]);
		});
	});
}
