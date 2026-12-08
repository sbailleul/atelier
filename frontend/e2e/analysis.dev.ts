/** In development, React runs effects twice and reports hydration mismatches. */
import { expect, test } from "@playwright/test";

import { expectBackCalls, field, heading, repoFor, urlOf } from "./analysis-helpers.ts";
import { openHydrated, watchConsole } from "./helpers.ts";

test("one call per analysis in strict mode, without warning", async ({ page, request }) => {
	const messages = watchConsole(page);
	const direct = repoFor("ok");
	await openHydrated(page, `/analyse?repo=${direct}`);
	await expect(heading(page)).toHaveText(direct);
	await expectBackCalls(request, direct, 1);

	const typed = repoFor("ok");
	await page.getByRole("link", { name: "Analyze another repository" }).click();
	await field(page).fill(urlOf(typed));
	await field(page).press("Enter");
	await expect(heading(page)).toHaveText(typed);
	await expectBackCalls(request, typed, 1);
	expect(messages).toEqual([]);
});
