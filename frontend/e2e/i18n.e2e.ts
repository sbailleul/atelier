/** Languages of ADR 0008, on the production build. */
import { expect, type Page, test } from "@playwright/test";

import { chooseLanguage, openHydrated, watchConsole } from "./helpers.ts";

const home = {
	en: "Understand a repository's workflows",
	fr: "Comprendre les workflows d'un dépôt",
};
const homeTitle = (lang: "en" | "fr") => `${home[lang]} · atelier`;

/** The apostrophe is escaped in the server rendered markup. */
const unescaped = (html: string) => html.replaceAll("&#x27;", "'");

const languageStatus = (page: Page) => page.getByRole("banner").getByRole("status");

const htmlLang = (page: Page) => page.locator("html");

test.describe("server rendering", () => {
	const cases: [name: string, headers: Record<string, string>, lang: "en" | "fr"][] = [
		["a French browser", { "accept-language": "fr-FR,fr;q=0.9,en;q=0.8" }, "fr"],
		["an English browser", { "accept-language": "en-GB, fr" }, "en"],
		["another language", { "accept-language": "de" }, "en"],
		["French as second choice", { "accept-language": "de, fr, en" }, "fr"],
		["no preference", { "accept-language": "" }, "en"],
		["a choice of English", { "accept-language": "fr", cookie: "lang=en" }, "en"],
		["a choice of French", { "accept-language": "en", cookie: "lang=fr" }, "fr"],
		["an unknown cookie value", { "accept-language": "fr", cookie: "lang=de" }, "fr"],
	];

	for (const [name, headers, lang] of cases) {
		test(`renders ${lang} for ${name}, without setting a cookie`, async ({ request }) => {
			const response = await request.get("/", { headers });
			expect(response.status()).toBe(200);
			expect(response.headers().vary).toContain("Accept-Language, Cookie");
			expect(response.headers()["set-cookie"]).toBeUndefined();
			const html = unescaped(await response.text());
			expect(html).toContain(`<html lang="${lang}">`);
			expect(html).toContain(home[lang]);
			expect(html).toContain(lang === "fr" ? 'aria-label="Langue"' : 'aria-label="Language"');
		});
	}

	test("answers an unknown address with a translated 404", async ({ request }) => {
		const response = await request.get("/nowhere", { headers: { "accept-language": "fr" } });
		expect(response.status()).toBe(404);
		expect(response.headers().vary).toContain("Accept-Language, Cookie");
		const html = await response.text();
		expect(html).toContain('<html lang="fr">');
		expect(html).toContain("Page introuvable");
		expect(html.match(/<title>[^<]*<\/title>/g)).toEqual([
			"<title>Page introuvable · atelier</title>",
		]);
	});
});

for (const [locale, lang] of [
	["fr-FR", "fr"],
	["en-US", "en"],
	["de-DE", "en"],
] as const) {
	test.describe(`browser in ${locale}`, () => {
		test.use({ locale });

		test(`hydrates in ${lang} without warning nor language request`, async ({ page }) => {
			const messages = watchConsole(page);
			const calls = watchServerCalls(page);
			await openHydrated(page, "/");
			await expect(htmlLang(page)).toHaveAttribute("lang", lang);
			await expect(page.getByRole("main")).toContainText(home[lang]);
			await expect(page).toHaveTitle(homeTitle(lang));
			await expect(languageStatus(page)).toBeEmpty();
			expect(calls).toEqual([]);
			expect(messages).toEqual([]);
		});
	});
}

/** Server functions called by the browser, as HTTP methods. */
function watchServerCalls(page: Page): string[] {
	const calls: string[] = [];
	page.on("request", (request) => {
		if (request.url().includes("/_serverFn/")) calls.push(request.method());
	});
	return calls;
}

test.describe("language switch, with a French browser", () => {
	test.use({ locale: "fr-FR" });

	test("translates in place and remembers the choice for a year", async ({ page, context }) => {
		const messages = watchConsole(page);
		await openHydrated(page, "/");
		expect(await context.cookies()).toEqual([]);
		await page.evaluate(() => Object.assign(window, { sameDocument: true }));
		const calls = watchServerCalls(page);

		await chooseLanguage(page, "English");

		await expect(htmlLang(page)).toHaveAttribute("lang", "en");
		await expect(page.getByRole("main")).toContainText(home.en);
		await expect(page.getByRole("group", { name: "Language" })).toBeVisible();
		await expect(languageStatus(page)).toHaveText("Language: English.");
		await expect(page.getByRole("button", { name: "English" })).toBeFocused();
		await expect(page.getByRole("button", { name: "English" })).toHaveAttribute(
			"aria-current",
			"true",
		);
		await expect(page.getByRole("button", { name: "Français" })).not.toHaveAttribute(
			"aria-current",
		);
		await expect.poll(async () => (await context.cookies()).length).toBe(1);
		const [cookie] = await context.cookies();
		expect(cookie).toMatchObject({
			name: "lang",
			value: "en",
			path: "/",
			sameSite: "Lax",
			secure: true,
		});
		const days = (cookie!.expires - Date.now() / 1000) / 86_400;
		expect(days).toBeGreaterThan(364);
		expect(days).toBeLessThanOrEqual(365);
		// Neither reload nor loader run again: the cookie is the only request.
		expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
		expect(calls).toEqual(["POST"]);

		// Next visit: the choice wins over the browser, from the server on.
		const response = await page.reload();
		expect(await response!.text()).toContain('<html lang="en">');
		await expect(page.getByRole("main")).toContainText(home.en);
		expect(messages).toEqual([]);
	});

	test("keeps the last of two quick choices", async ({ page, context }) => {
		await openHydrated(page, "/");
		const calls = watchServerCalls(page);
		await chooseLanguage(page, "English");
		await chooseLanguage(page, "Français");
		await expect.poll(() => calls.length).toBe(2);
		await expect.poll(async () => (await context.cookies())[0]?.value).toBe("fr");
		await expect(languageStatus(page)).toHaveText("Langue : français.");
	});

	test("is the first stop of the keyboard and works with Enter", async ({ page }) => {
		await openHydrated(page, "/");
		await page.keyboard.press("Tab");
		const english = page.getByRole("button", { name: "English" });
		await expect(english).toBeFocused();
		await expect(english).toHaveCSS("outline-style", "solid");
		await page.keyboard.press("Enter");
		await expect(htmlLang(page)).toHaveAttribute("lang", "en");
		await page.keyboard.press("Tab");
		await expect(page.getByRole("button", { name: "Français" })).toBeFocused();
	});

	test("translates the not found page and its title, then leads home", async ({ page }) => {
		await openHydrated(page, "/nowhere");
		await expect(page).toHaveTitle("Page introuvable · atelier");
		const calls = watchServerCalls(page);
		await chooseLanguage(page, "English");
		await expect(page).toHaveTitle("Page not found · atelier");
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
		await expect.poll(() => calls).toEqual(["POST"]);

		await page.getByRole("link", { name: "Back to home" }).click();
		await expect(page).toHaveURL("/");
		await expect(page).toHaveTitle(homeTitle("en"));
		await expect(page.getByRole("main")).toContainText(home.en);
		await expect(htmlLang(page)).toHaveAttribute("lang", "en");
		// The home page loads no data, and the language is not asked again.
		expect(calls).toEqual(["POST"]);
	});
});

test("fits the header on one line at 320 px, with 44 px targets", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await openHydrated(page, "/");
	const name = (await page.locator("header > span").boundingBox())!;
	for (const language of ["English", "Français"]) {
		await chooseLanguage(page, language);
		const box = (await page.getByRole("button", { name: language }).boundingBox())!;
		expect(box.height).toBeGreaterThanOrEqual(44);
		expect(box.y).toBeLessThan(name.y + name.height);
		expect(box.y + box.height).toBeGreaterThan(name.y);
		await expect(page.getByRole("button", { name: language })).toHaveCSS(
			"text-decoration-line",
			"underline",
		);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	}
});

test("leaves the French trial page without the selector, marked as French", async ({ page }) => {
	await page.goto("/lab/graph");
	await expect(page.getByRole("main")).toHaveAttribute("lang", "fr");
	await expect(htmlLang(page)).toHaveAttribute("lang", "en");
	await expect(page.getByRole("button", { name: "English" })).toHaveCount(0);
});
