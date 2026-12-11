/** Entry of a repository and `/analyze?repo=`, on the production build and a fake back. */
import { expect, type Page, test } from "@playwright/test";

import {
	announcement,
	backCalls,
	expectBackCalls,
	field,
	heading,
	release,
	repoFor,
	urlOf,
} from "./analysis-helpers.ts";
import { chooseLanguage, openHydrated, watchConsole } from "./helpers.ts";

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

const analyzeUrl = (repo: string) => `/analyze?repo=${repo}`;

async function submit(page: Page, value: string) {
	await field(page).fill(value);
	await field(page).press("Enter");
}

const submitFromHome = async (page: Page, repo: string) => {
	await openHydrated(page, "/");
	await submit(page, urlOf(repo));
};

test.describe("server rendering", () => {
	test("renders the pending state without calling the back", async ({ request }) => {
		const repo = repoFor("ok");
		const response = await request.get(analyzeUrl(repo), {
			headers: { "accept-language": "fr" },
		});
		expect(response.status()).toBe(200);
		const html = await response.text();
		expect(html).toContain(`<title>Analyse de ${repo} · atelier</title>`);
		expect(html).toContain("Analyse en cours");
		expect(html).toContain("<noscript>");
		expect(await backCalls(request, repo)).toEqual([]);
	});

	test("replaces the address of a `.git` suffix or a trailing slash", async ({ request }) => {
		for (const suffix of [".git", "/"]) {
			const response = await request.get(`/analyze?repo=o/r${suffix}`, { maxRedirects: 0 });
			expect(response.status()).toBe(307);
			expect(response.headers().location).toBe("/analyze?repo=o/r");
		}
	});

	test("accepts an encoded slash", async ({ page, request }) => {
		const repo = repoFor("ok");
		await page.goto(`/analyze?repo=${encodeURIComponent(repo)}`);
		await expect(heading(page)).toHaveText(repo);
		await expectBackCalls(request, repo, 1);
	});
});

for (const [name, search] of [
	["no repository", ""],
	["a repeated one", "?repo=o/a&repo=o/b"],
	["too many segments", "?repo=o/r/s"],
	["a full URL", "?repo=https://github.com/o/r"],
	["a number", "?repo=42"],
] as const) {
	test(`an address with ${name} is invalid: no call, empty field`, async ({ page }) => {
		const messages = watchConsole(page);
		const calls: string[] = [];
		page.on("request", (request) => {
			if (request.method() === "POST") calls.push(request.url());
		});
		await openHydrated(page, `/analyze${search}`);
		await expect(heading(page)).toHaveText("Adresse invalide");
		await expect(page).toHaveTitle("Adresse invalide · atelier");
		await expect(page.getByRole("main")).toContainText("Aucune analyse n'a été lancée.");
		await expect(field(page)).toHaveValue("");
		expect(calls).toEqual([]);
		expect(messages).toEqual([]);
	});
}

test("from an invalid address, a valid URL opens its own", async ({ page, request }) => {
	const repo = repoFor("ok");
	await openHydrated(page, "/analyze");
	await submit(page, urlOf(repo));
	await expect(page).toHaveURL(analyzeUrl(repo));
	await expect(heading(page)).toHaveText(repo);
	await expectBackCalls(request, repo, 1);
});

test("a badly formed URL stays on the field, without any call", async ({ page }) => {
	await openHydrated(page, "/");
	await expect(page).toHaveTitle("Comprendre les workflows d'un dépôt · atelier");
	const calls: string[] = [];
	page.on("request", (request) => calls.push(request.url()));
	for (const [value, message] of [
		["", "indiquez une URL de la forme"],
		["owner/repo", "indiquez une URL de la forme"],
		["https://gitlab.com/o/r", "seuls les dépôts github.com"],
	] as const) {
		await field(page).fill(value);
		await page.getByRole("button", { name: "Analyser" }).click();
		await expect(field(page)).toBeFocused();
		await expect(field(page)).toHaveAttribute("aria-invalid", "true");
		await expect(field(page)).toHaveAccessibleDescription(new RegExp(message));
		await expect(page).toHaveURL("/");
	}
	expect(calls).toEqual([]);
});

test("analyzes with Enter and shows the header of the result", async ({ page, request }) => {
	const messages = watchConsole(page);
	const repo = repoFor("held");
	await openHydrated(page, "/");
	await submit(page, `  ${urlOf(repo)}  `);

	await expect(page).toHaveURL(analyzeUrl(repo));
	await expect(heading(page)).toHaveText("Analyse en cours");
	await expect(page).toHaveTitle(`Analyse de ${repo} · atelier`);
	await expect(announcement(page)).toHaveText(`Analyse de ${repo} en cours.`);
	await expectBackCalls(request, repo, 1);
	await release(request, repo);

	await expect(heading(page)).toHaveText(repo);
	await expect(heading(page)).toBeFocused();
	await expect(page).toHaveTitle(`${repo} · atelier`);
	const main = page.getByRole("main");
	await expect(main).toContainText("Branche main · commit 0123456");
	await expect(main).toContainText("1 workflow · 1 dépendance unique");
	await expect(main).toContainText("Analyse du 5 déc. 2026 à 15:05");
	await expect(main).not.toContainText("Résultat partiel");
	await expect(announcement(page)).toHaveText("Analyse terminée : 1 workflow.");

	// Changing the language translates in place, without a new analysis.
	await chooseLanguage(page, "English");
	await expect(main).toContainText("1 workflow · 1 unique dependency");
	await expect(main).toContainText(/Analyzed on Dec 5, 2026 at 3:05\sPM/);
	await expect(announcement(page)).toBeEmpty();
	await expect(page.getByRole("button", { name: "English" })).toBeFocused();
	await expectBackCalls(request, repo, 1);
	expect(messages).toEqual([]);
});

test("says that a result is partial", async ({ page }) => {
	const repo = repoFor("partial");
	await page.goto(analyzeUrl(repo));
	await expect(page).toHaveTitle(`${repo}, résultat partiel · atelier`);
	await expect(page.getByRole("main")).toContainText(
		"2 workflows · au moins 3 dépendances uniques · 1 élément non analysé",
	);
	await expect(page.getByRole("heading", { name: "Résultat partiel" })).toBeVisible();
	await expect(announcement(page)).toHaveText(
		"Analyse terminée : 2 workflows, 1 élément non analysé. Résultat partiel.",
	);
});

test("cancel goes back to the filled field and ignores the late answer", async ({
	page,
	request,
}) => {
	const messages = watchConsole(page);
	const repo = repoFor("held");
	await submitFromHome(page, repo);
	await expectBackCalls(request, repo, 1);
	await page.getByRole("button", { name: "Annuler" }).click();

	await expect(page).toHaveURL("/");
	await expect(field(page)).toHaveValue(urlOf(repo));
	await release(request, repo);
	await expect(page).toHaveURL("/");
	await expect(heading(page)).toHaveText("Comprendre les workflows d'un dépôt");
	await expect(announcement(page)).toBeEmpty();
	expect(messages).toEqual([]);
});

test("cancel also works after a direct opening", async ({ page }) => {
	const repo = repoFor("held");
	await openHydrated(page, analyzeUrl(repo));
	await page.getByRole("button", { name: "Annuler" }).click();
	await expect(page).toHaveURL("/");
	await expect(field(page)).toHaveValue(urlOf(repo));
});

test("back while loading abandons the wait", async ({ page, request }) => {
	const repo = repoFor("held");
	await submitFromHome(page, repo);
	await expectBackCalls(request, repo, 1);
	await page.goBack();
	await expect(page).toHaveURL("/");
	await expect(field(page)).toHaveValue(urlOf(repo));
	await release(request, repo);

	// Nothing was received: going forward asks for it again.
	await page.goForward();
	await expect(heading(page)).toHaveText("Analyse en cours");
	await expectBackCalls(request, repo, 2);
	await release(request, repo);
	await expect(heading(page)).toHaveText(repo);
});

for (const [scenario, title] of [
	["ok", undefined],
	["boom", "Analyse impossible"],
] as const) {
	test(`back then forward shows the ${scenario} answer without a call`, async ({
		page,
		request,
	}) => {
		const repo = repoFor(scenario);
		await submitFromHome(page, repo);
		await expect(heading(page)).toHaveText(title ?? repo);
		await page.goBack();
		await expect(field(page)).toHaveValue(urlOf(repo));
		await page.goForward();
		await expect(heading(page)).toHaveText(title ?? repo);
		await expectBackCalls(request, repo, 1);
	});
}

test("analyzing another repository starts from an empty field", async ({ page }) => {
	await submitFromHome(page, repoFor("ok"));
	await page.getByRole("link", { name: "Analyser un autre dépôt" }).click();
	await expect(page).toHaveURL("/");
	await expect(field(page)).toHaveValue("");
});

for (const [when, scenario] of [
	["while loading", "held"],
	["after the answer", "ok"],
] as const) {
	test(`back ${when} fills the field with what was sent after the empty one`, async ({
		page,
		request,
	}) => {
		await submitFromHome(page, repoFor("ok"));
		await page.getByRole("link", { name: "Analyser un autre dépôt" }).click();
		await expect(field(page)).toHaveValue("");
		const second = repoFor(scenario);
		await submit(page, urlOf(second));
		await expectBackCalls(request, second, 1);
		await expect(heading(page)).toHaveText(scenario === "held" ? "Analyse en cours" : second);
		await page.goBack();
		await expect(page).toHaveURL("/");
		await expect(field(page)).toHaveValue(urlOf(second));
	});
}

test("without workflows, analyzing another repository leads to an empty field", async ({
	page,
	request,
}) => {
	const messages = watchConsole(page);
	const repo = repoFor("empty");
	await submitFromHome(page, repo);
	await expect(heading(page)).toHaveText("Aucun workflow");
	await expect(heading(page)).toBeFocused();
	await expect(page).toHaveTitle("Aucun workflow · atelier");
	await expect(page.getByRole("main")).toContainText("aucun fichier YAML");
	await expect(announcement(page)).toHaveText("L'analyse a échoué : Aucun workflow.");
	await expect(page.locator("body")).not.toContainText(/upstream/i);
	// Nothing here can send the same repository again.
	await expect(field(page)).toHaveCount(0);

	await page.getByRole("link", { name: "Analyser un autre dépôt" }).click();
	await expect(page).toHaveURL("/");
	await expect(field(page)).toHaveValue("");
	await expectBackCalls(request, repo, 1);
	expect(messages).toEqual([]);
});

test("reloading asks again, once", async ({ page, request }) => {
	const repo = repoFor("ok");
	await page.goto(analyzeUrl(repo));
	await expect(heading(page)).toHaveText(repo);
	await page.reload();
	await expect(heading(page)).toHaveText(repo);
	await expectBackCalls(request, repo, 2);
});

const errors: [scenario: string, title: string, message: string | RegExp, action: string][] = [
	["missing", "Dépôt inaccessible", "Ce dépôt est inexistant ou privé.", "Analyser"],
	["denied", "Accès refusé", "Vérifiez l'adresse ou analysez un autre dépôt.", "Analyser"],
	[
		"rate-limited",
		"Limite d'analyses atteinte",
		/Réessayez après \d\d:\d\d \(heure locale\)\./,
		"Réessayer",
	],
	["rate-bare", "Limite d'analyses atteinte", "Réessayez dans quelques minutes.", "Réessayer"],
	["quota", "Quota GitHub atteint", /Réessayez après .*\d\d:\d\d \(heure locale\)/, "Réessayer"],
	["quota-bare", "Quota GitHub atteint", "Réessayez plus tard.", "Réessayer"],
	["busy", "Service occupé", "Réessayez dans 10 secondes.", "Réessayer"],
	["busy-bare", "Service occupé", "Réessayez dans quelques instants.", "Réessayer"],
	["timeout", "Analyse trop longue", "après 30 secondes", "Réessayer"],
	["github", "Analyse impossible", "GitHub a répondu de façon inattendue", "Réessayer"],
	["refused", "Analyse impossible", "Rechargez la page", "Recharger la page"],
	["boom", "Analyse impossible", "Le service a rencontré une erreur.", "Réessayer"],
	["novel", "Analyse impossible", "Le service a rencontré une erreur.", "Réessayer"],
	["drop", "Analyse impossible", "Le service ne répond pas", "Réessayer"],
];

for (const [scenario, title, message, action] of errors) {
	test(`error ${scenario}: ${title}, field kept, one call`, async ({ page, request }) => {
		const messages = watchConsole(page);
		const repo = repoFor(scenario);
		await submitFromHome(page, repo);
		await expect(heading(page)).toHaveText(title);
		await expect(heading(page)).toBeFocused();
		await expect(page).toHaveTitle(`${title} · atelier`);
		await expect(page.getByRole("main")).toContainText(message);
		await expect(field(page)).toHaveValue(urlOf(repo));
		await expect(page.getByRole("button", { name: action })).toBeEnabled();
		await expect(announcement(page)).toHaveText(`L'analyse a échoué : ${title}.`);
		await expect(page.locator("body")).not.toContainText(/upstream/i);
		await expectBackCalls(request, repo, 1);
		expect(messages).toEqual([]);
	});
}

test("sending the same URL again retries at the same address", async ({ page, request }) => {
	const repo = repoFor("boom");
	await submitFromHome(page, repo);
	await expect(heading(page)).toHaveText("Analyse impossible");
	await page.getByRole("button", { name: "Réessayer" }).click();
	await expectBackCalls(request, repo, 2);
	await expect(heading(page)).toBeFocused();
	await expect(page).toHaveURL(analyzeUrl(repo));

	const other = repoFor("ok");
	await submit(page, urlOf(other));
	await expect(page).toHaveURL(analyzeUrl(other));
	await expect(heading(page)).toHaveText(other);
});

test("reloads the page when the request was not understood", async ({ page, request }) => {
	const repo = repoFor("refused");
	await openHydrated(page, analyzeUrl(repo));
	await page.getByRole("button", { name: "Recharger la page" }).click();
	await expectBackCalls(request, repo, 2);
	// Enter in the field still sends it, although the button reloads.
	await expect(heading(page)).toHaveText("Analyse impossible");
	await field(page).press("Enter");
	await expectBackCalls(request, repo, 3);
});

test("refuses an analysis asked from another site", async ({ page, request, baseURL }) => {
	const repo = repoFor("ok");
	// The call the application itself makes, to replay it with other origins.
	const sent = page.waitForRequest(/\/_serverFn\//);
	await page.goto(analyzeUrl(repo));
	const call = await sent;
	await expect(heading(page)).toHaveText(repo);

	const replay = (origin: Record<string, string>) =>
		request.post(call.url(), {
			data: call.postData()!,
			headers: {
				"content-type": "application/json",
				"x-tsr-serverfn": "true",
				accept: "application/json",
				...origin,
			},
		});
	const elsewhere = "https://elsewhere.example";
	const refused: Record<string, string>[] = [
		{ "sec-fetch-site": "cross-site", origin: elsewhere },
		{ "sec-fetch-site": "same-site" },
		{ origin: elsewhere },
		{ referer: `${elsewhere}/page` },
		{},
	];
	for (const origin of refused) {
		expect((await replay(origin)).status(), JSON.stringify(origin)).toBe(403);
	}
	await expectBackCalls(request, repo, 1);

	// Control: the same request from our own origin goes through.
	expect((await replay({ origin: new URL(baseURL!).origin })).status()).toBe(200);
	await expectBackCalls(request, repo, 2);
});

test("sends the address of the connection, whatever the visitor claims", async ({
	page,
	request,
}) => {
	const claimed = "198.51.100.9";
	await page.setExtraHTTPHeaders({
		"x-client-ip": claimed,
		"x-forwarded-for": claimed,
		"x-real-ip": claimed,
		forwarded: `for=${claimed}`,
	});
	const repo = repoFor("ok");
	await page.goto(analyzeUrl(repo));
	await expect(heading(page)).toHaveText(repo);
	const [headers] = await backCalls(request, repo);
	expect(headers!["x-client-ip"]).toMatch(/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/);
	expect(JSON.stringify(headers)).not.toContain(claimed);
});

test("the router error screen is translated and titled", async ({ page }) => {
	await openHydrated(page, "/");
	// The code of the result page cannot be loaded: the router shows its error screen.
	await page.route(/\/assets\/analyze-.*\.js$/, (route) => route.abort());
	await submit(page, urlOf(repoFor("ok")));
	await expect(heading(page)).toHaveText("Une erreur est survenue");
	await expect(page).toHaveTitle("Une erreur est survenue · atelier");
	await expect(page.getByRole("button", { name: "Recharger la page" })).toBeVisible();
	await expect(page.getByRole("link", { name: "Retour à l'accueil" })).toBeVisible();
	await expect(page.locator("body")).not.toContainText(/import|fetch|module/i);
});

for (const [colorScheme, background, button] of [
	["light", "rgb(255, 255, 255)", "rgb(29, 78, 216)"],
	["dark", "rgb(11, 16, 32)", "rgb(147, 180, 255)"],
] as const) {
	test.describe(`${colorScheme} system theme`, () => {
		test.use({ colorScheme });

		test("applies the tokens of the hand-off", async ({ page }) => {
			await openHydrated(page, "/");
			await expect(page.locator("body")).toHaveCSS("background-color", background);
			await expect(page.getByRole("button", { name: "Analyser" })).toHaveCSS(
				"background-color",
				button,
			);
		});
	});
}

test("fits 320 px, with 48 px controls, in every state", async ({ page, request }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	const noOverflow = async () =>
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	const tall = async (name: string) => {
		const box = await page.getByRole("button", { name }).boundingBox();
		expect(box!.height).toBeGreaterThanOrEqual(48);
	};
	const long = `held/${"x".repeat(90)}${repoFor("a").slice(2)}`;
	await openHydrated(page, "/");
	await noOverflow();
	await tall("Analyser");
	expect((await field(page).boundingBox())!.height).toBeGreaterThanOrEqual(48);
	await submit(page, urlOf(long));
	await expect(heading(page)).toHaveText("Analyse en cours");
	await noOverflow();
	await tall("Annuler");
	await expectBackCalls(request, long, 1);
	await release(request, long);
	await expect(heading(page)).toHaveText(long);
	await noOverflow();
	const missing = `missing/${"y".repeat(100)}`;
	await page.goto(analyzeUrl(missing));
	await expect(heading(page)).toHaveText("Dépôt inaccessible");
	await noOverflow();
});
