/** Page of a snapshot, `/s/<id>`, on the production build and a fake back. */
import { expect, type Page, test } from "@playwright/test";

import {
	announcement,
	backCalls,
	expectBackCalls,
	heading,
	release,
	snapshotIdFor,
	snapshotRepo,
} from "./analysis-helpers.ts";
import { chooseLanguage, graphNodes, openHydrated, tab, watchConsole } from "./helpers.ts";

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

const path = (id: string) => `/s/${id}`;

const openSnapshot = async (page: Page, scenario: string) => {
	const id = snapshotIdFor(scenario);
	await openHydrated(page, path(id));
	return id;
};

const main = (page: Page) => page.getByRole("main");

/** The post requests the browser makes: server functions, none of them while rendering. */
function watchCalls(page: Page) {
	const calls: string[] = [];
	page.on("request", (request) => {
		if (request.method() === "POST") calls.push(request.url());
	});
	return calls;
}

test.describe("server rendering", () => {
	test("renders the loading state without calling the back, not indexed, no referrer", async ({
		request,
	}) => {
		const id = snapshotIdFor("0001");
		const response = await request.get(path(id), { headers: { "accept-language": "fr" } });
		expect(response.status()).toBe(200);
		const html = await response.text();
		expect(html).toContain("<title>Chargement de l&#x27;instantané · atelier</title>");
		expect(html).toContain("<noscript>");
		expect(html).toContain("JavaScript est nécessaire pour afficher un instantané.");
		expect(html).toMatch(/<meta[^>]*name="robots"[^>]*content="noindex"/);
		expect(html).toMatch(/<meta[^>]*name="referrer"[^>]*content="no-referrer"/);
		expect(response.headers()["x-robots-tag"]).toBe("noindex");
		expect(response.headers()["referrer-policy"]).toBe("no-referrer");
		expect(html).not.toContain(snapshotRepo(id));
		expect(await backCalls(request, id)).toEqual([]);
	});

	test("renders it in English for an English visitor", async ({ request }) => {
		const response = await request.get(path(snapshotIdFor("0001")), {
			headers: { "accept-language": "en" },
		});
		const html = await response.text();
		expect(html).toContain("<title>Loading snapshot · atelier</title>");
		expect(html).toContain("JavaScript is required to display a snapshot.");
	});
});

test.describe("a snapshot", () => {
	test("shows the same result, the banner, no analysis, the focus on the title", async ({
		page,
		request,
	}) => {
		const messages = watchConsole(page);
		const id = await openSnapshot(page, "0001");
		const repo = snapshotRepo(id);
		await expect(heading(page)).toHaveText(repo);
		await expect(heading(page)).toBeFocused();
		await expect(page).toHaveTitle(`${repo}, instantané · atelier`);
		await expect(page.getByRole("heading", { level: 2, name: "Instantané" })).toBeVisible();
		await expect(main(page)).toContainText(
			"Analyse du 5 déc. 2026 à 15:05. Ce résultat est figé : le dépôt a pu changer depuis. Toute personne qui a ce lien peut le voir. Disponible jusqu'au 10 mars 2027.",
		);
		// Graph by default, with the nodes of the document.
		await expect(tab(page, "Graphe")).toHaveAttribute("aria-selected", "true");
		await expect(graphNodes(page).first()).toBeAttached({ timeout: 60_000 });
		await expect(graphNodes(page)).toHaveCount(2);
		await expect(announcement(page)).toHaveText("Instantané affiché : 1 workflow.");
		await expectBackCalls(request, id, 1);
		// Nothing was analyzed.
		expect(await backCalls(request, repo)).toEqual([]);
		expect(messages).toEqual([]);
	});

	test("is shown in English, and a change of language reads nothing again", async ({
		page,
		request,
	}) => {
		const id = await openSnapshot(page, "0001");
		await expect(heading(page)).toHaveText(snapshotRepo(id));
		await chooseLanguage(page, "English");
		await expect(page.getByRole("heading", { level: 2, name: "Snapshot" })).toBeVisible();
		await expect(main(page)).toContainText(
			"Analyzed on Dec 5, 2026 at 3:05 PM. This result is frozen: the repository may have changed since. Anyone with this link can view it. Available until Mar 10, 2027.",
		);
		await expect(page.getByRole("link", { name: "Analyze this repository now" })).toBeVisible();
		await expect(page).toHaveTitle(`${snapshotRepo(id)}, snapshot · atelier`);
		await expectBackCalls(request, id, 1);
	});

	test("is read again at each opening of the page, back button included", async ({
		page,
		request,
	}) => {
		const id = await openSnapshot(page, "0001");
		await expect(heading(page)).toHaveText(snapshotRepo(id));
		await expectBackCalls(request, id, 1);
		await page.getByRole("link", { name: "Analyser un autre dépôt" }).click();
		// The page of the snapshot has left the screen, not only the address.
		await expect(heading(page)).toHaveText("Comprendre les workflows d'un dépôt");
		await page.goBack();
		await expect(heading(page)).toHaveText(snapshotRepo(id));
		await expectBackCalls(request, id, 2);
	});

	test("analyzes the current state only on request, even after an analysis of the same repository", async ({
		page,
		request,
	}) => {
		const calls = watchCalls(page);
		const id = await openSnapshot(page, "0001");
		const repo = snapshotRepo(id);
		await expect(heading(page)).toHaveText(repo);
		expect(await backCalls(request, repo)).toEqual([]);
		const action = page.getByRole("link", { name: "Analyser l'état actuel de ce dépôt" });
		await expect(action).toHaveAttribute("href", `/analyze?repo=${repo}`);
		await action.click();
		await expect(page).toHaveURL(`/analyze?repo=${repo}`);
		await expect(page).toHaveTitle(`${repo} · atelier`);
		await expectBackCalls(request, repo, 1);
		await page.goBack();
		await expect(heading(page)).toHaveText(repo);
		await expect(page.getByRole("heading", { level: 2, name: "Instantané" })).toBeVisible();
		await page.getByRole("link", { name: "Analyser l'état actuel de ce dépôt" }).click();
		await expect(page).toHaveURL(`/analyze?repo=${repo}`);
		await expectBackCalls(request, repo, 2);
		expect(calls.length).toBeGreaterThan(0);
	});

	test("a partial snapshot never says when to analyze again", async ({ page }) => {
		const id = await openSnapshot(page, "0002");
		const repo = snapshotRepo(id);
		await expect(heading(page)).toHaveText(repo);
		await expect(page).toHaveTitle(`${repo}, instantané partiel · atelier`);
		await expect(page.getByRole("heading", { level: 2, name: "Résultat partiel" })).toBeVisible();
		await expect(main(page)).toContainText("Quota GitHub atteint");
		await expect(main(page)).not.toContainText("Nouvelle analyse possible");
		await expect(page.getByRole("status").filter({ hasText: "Résultat partiel." })).toHaveText(
			"Instantané affiché : 1 workflow, 2 éléments non analysés. Résultat partiel.",
		);
	});

	test("an old snapshot with values and kinds this front does not know is displayed", async ({
		page,
	}) => {
		const messages = watchConsole(page);
		const id = await openSnapshot(page, "0003");
		await expect(heading(page)).toHaveText(snapshotRepo(id));
		await tab(page, "Liste").click();
		await expect(page.getByRole("tabpanel", { name: "Liste" })).toBeVisible();
		await expect(
			page.getByRole("tabpanel", { name: "Liste" }).getByRole("listitem").first(),
		).toBeVisible();
		expect(messages).toEqual([]);
	});

	test("keeps the view picked earlier in the visit", async ({ page }) => {
		const id = await openSnapshot(page, "0001");
		await expect(heading(page)).toHaveText(snapshotRepo(id));
		await tab(page, "Liste").click();
		await page.getByRole("link", { name: "Analyser un autre dépôt" }).click();
		await expect(heading(page)).toHaveText("Comprendre les workflows d'un dépôt");
		await page.goBack();
		await expect(tab(page, "Liste")).toHaveAttribute("aria-selected", "true");
	});
});

test.describe("the removal contact", () => {
	test("is a mailto link with the address in its text, the subject and the address of the snapshot", async ({
		page,
		baseURL,
	}) => {
		const id = await openSnapshot(page, "0001");
		await expect(heading(page)).toHaveText(snapshotRepo(id));
		const contact = page.getByRole("link", { name: "Demander le retrait : removal@example.test" });
		const href = new URL((await contact.getAttribute("href"))!);
		expect(href.protocol).toBe("mailto:");
		expect(href.pathname).toBe("removal@example.test");
		expect(href.searchParams.get("subject")).toBe("Demande de retrait d'un instantané");
		expect(href.searchParams.get("body")).toBe(`${baseURL}${path(id)}`);
		// Last of the page, after the views.
		const last = await main(page).evaluate((element) => {
			const links = element.querySelectorAll("a");
			return links[links.length - 1]?.getAttribute("href")?.startsWith("mailto:");
		});
		expect(last).toBe(true);
		await chooseLanguage(page, "English");
		const english = page.getByRole("link", { name: "Request removal: removal@example.test" });
		const query = new URL((await english.getAttribute("href"))!).searchParams;
		expect(query.get("subject")).toBe("Snapshot removal request");
	});

	test("is not shown on a snapshot that is not displayed", async ({ page }) => {
		await openSnapshot(page, "0004");
		await expect(heading(page)).toHaveText("Instantané introuvable");
		await expect(page.getByRole("link", { name: /retrait/ })).toHaveCount(0);
		await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
	});
});

test.describe("links and referrer", () => {
	test("every external link of a snapshot carries noreferrer", async ({ page }) => {
		const id = await openSnapshot(page, "0003");
		await expect(heading(page)).toHaveText(snapshotRepo(id));
		await tab(page, "Liste").click();
		const rows = page.locator("button[data-row][aria-expanded='false']");
		// Each click opens one detail: the next closed row is always the first.
		for (let opened = 0; opened < 40 && (await rows.count()) > 0; opened++) {
			await rows.first().click();
		}
		const external = page.locator('a[href^="http"]');
		await expect.poll(() => external.count()).toBeGreaterThan(0);
		for (const link of await external.all()) {
			expect(await link.getAttribute("rel")).toContain("noreferrer");
		}
	});
});

test.describe("a snapshot that is not displayed", () => {
	const SAME_TEXT =
		"Aucun instantané n'est disponible à cette adresse. Vérifiez qu'elle est entière.";

	test("unknown, expired or removed: one message, a link home, no repository name", async ({
		page,
		request,
	}) => {
		const id = await openSnapshot(page, "0004");
		await expect(heading(page)).toHaveText("Instantané introuvable");
		await expect(heading(page)).toBeFocused();
		await expect(page).toHaveTitle("Instantané introuvable · atelier");
		await expect(page.getByRole("heading", { level: 2 })).toHaveText(
			"Ce lien ne mène à aucun instantané",
		);
		await expect(main(page)).toContainText(SAME_TEXT);
		await expect(main(page)).not.toContainText(snapshotRepo(id));
		await expect(announcement(page)).toHaveText("Instantané introuvable");
		await expect(page.getByRole("button", { name: "Réessayer" })).toHaveCount(0);
		await expectBackCalls(request, id, 1);
		await page.getByRole("link", { name: "Analyser un dépôt" }).click();
		await expect(page).toHaveURL("/");
	});

	for (const [name, id] of [
		["too short", "0123456789abcdef"],
		["upper case", "0123456789ABCDEF0123456789ABCDEF"],
		["too long", "0123456789abcdef0123456789abcdef0"],
		["not hexadecimal", "0123456789abcdef0123456789abcdeg"],
		["encoded path", "..%2f..%2fetc%2fpasswd"],
	]) {
		test(`a malformed address (${name}) is the same screen, with no call`, async ({
			page,
			request,
		}) => {
			const calls = watchCalls(page);
			const messages = watchConsole(page);
			await openHydrated(page, path(id));
			await expect(heading(page)).toHaveText("Instantané introuvable");
			await expect(main(page)).toContainText(SAME_TEXT);
			await expect(page).toHaveTitle("Instantané introuvable · atelier");
			expect(calls).toEqual([]);
			expect(messages).toEqual([]);
			expect(await backCalls(request, id)).toEqual([]);
		});
	}

	test("the same screen in English", async ({ page }) => {
		await openHydrated(page, path("nope"));
		await chooseLanguage(page, "English");
		await expect(heading(page)).toHaveText("Snapshot not found");
		await expect(main(page)).toContainText(
			"No snapshot is available at this address. Check that you have the whole address.",
		);
		await expect(page.getByRole("link", { name: "Analyze a repository" })).toBeVisible();
	});

	test("cannot be checked: the time of the day, and the link is not lost", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-13T10:00:00+01:00"));
		await openSnapshot(page, "0005");
		await expect(heading(page)).toHaveText("Instantané indisponible");
		await expect(heading(page)).toBeFocused();
		await expect(page).toHaveTitle("Instantané indisponible · atelier");
		await expect(page.getByRole("heading", { level: 2 })).toHaveText(
			"Impossible de vérifier l'instantané pour le moment",
		);
		await expect(main(page)).toContainText(
			"Nous ne pouvons pas vérifier que les dépôts qu'il montre sont toujours publics. Le lien n'est pas perdu : réessayez après 11:00 (heure locale).",
		);
		await expect(announcement(page)).toHaveText("Instantané indisponible");
	});

	test("cannot be checked: the date comes first when it is another day", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-13T10:00:00+01:00"));
		await openSnapshot(page, "000b");
		await expect(main(page)).toContainText(
			/réessayez après 14 déc\. 2026.* 11:00 \(heure locale\)\./,
		);
	});

	test("cannot be checked, without a time to resume", async ({ page }) => {
		await openSnapshot(page, "000c");
		await expect(main(page)).toContainText("Le lien n'est pas perdu : réessayez plus tard.");
		await expect(main(page)).not.toContainText("heure locale");
	});

	test("viewing limit: the time of the day, the date when it is another day", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-13T10:00:00+01:00"));
		await openSnapshot(page, "0006");
		await expect(heading(page)).toHaveText("Limite de consultation atteinte");
		await expect(page).toHaveTitle("Limite de consultation atteinte · atelier");
		await expect(page.getByRole("heading", { level: 2 })).toHaveText(
			"Patientez avant d'ouvrir cet instantané",
		);
		await expect(main(page)).toContainText(
			"Trop d'instantanés ont été consultés depuis votre connexion. Le lien n'est pas perdu : réessayez après 10:06 (heure locale).",
		);
		await openSnapshot(page, "000d");
		await expect(main(page)).toContainText(
			/réessayez après 14 déc\. 2026.* 11:00 \(heure locale\)\./,
		);
	});

	test("viewing limit, without a time to resume", async ({ page }) => {
		await openSnapshot(page, "000e");
		await expect(heading(page)).toHaveText("Limite de consultation atteinte");
		await expect(main(page)).toContainText("Le lien n'est pas perdu : réessayez plus tard.");
	});

	for (const scenario of ["0007", "0008"]) {
		test(`a failure to load (${scenario}): the link is unchanged`, async ({ page }) => {
			await openSnapshot(page, scenario);
			await expect(heading(page)).toHaveText("Instantané indisponible");
			await expect(heading(page)).toBeFocused();
			await expect(page.getByRole("heading", { level: 2 })).toHaveText(
				"Impossible d'afficher l'instantané",
			);
			await expect(main(page)).toContainText(
				"Le service n'a pas répondu comme prévu. Le lien reste le même : réessayez dans quelques instants.",
			);
			// Nothing of the service is shown.
			await expect(main(page)).not.toContainText("Upstream title");
			await expect(page.getByRole("button", { name: "Réessayer" })).toBeEnabled();
		});
	}

	test("try again succeeds through the loading state, and moves the focus to the title", async ({
		page,
		request,
	}) => {
		const id = await openSnapshot(page, "000a");
		await expect(heading(page)).toHaveText("Instantané indisponible");
		await page.getByRole("button", { name: "Réessayer" }).click();
		await expect(heading(page)).toHaveText(snapshotRepo(id));
		await expect(heading(page)).toBeFocused();
		await expectBackCalls(request, id, 2);
	});

	test("try again stays active before the time given, and nothing retries by itself", async ({
		page,
		request,
	}) => {
		const id = await openSnapshot(page, "0005");
		await expect(heading(page)).toHaveText("Instantané indisponible");
		const retry = page.getByRole("button", { name: "Réessayer" });
		await expect(retry).toBeEnabled();
		await expectBackCalls(request, id, 1);
		await retry.click();
		await expect(heading(page)).toHaveText("Instantané indisponible");
		await expectBackCalls(request, id, 2);
		// No automatic retry: the count stays.
		await page.waitForTimeout(500);
		expect((await backCalls(request, id)).length).toBe(2);
	});
});

test.describe("loading", () => {
	test("announces up to 30 seconds, offers no way to cancel, then shows the snapshot", async ({
		page,
		request,
	}) => {
		const id = snapshotIdFor("0009");
		await openHydrated(page, path(id));
		await expect(heading(page)).toHaveText("Chargement de l'instantané");
		await expect(page).toHaveTitle("Chargement de l'instantané · atelier");
		await expect(main(page)).toContainText(
			"Vérification de l'instantané… Cela peut prendre jusqu'à 30 secondes.",
		);
		await expect(announcement(page)).toHaveText("Chargement de l'instantané");
		await expect(page.getByRole("button", { name: /Annuler|Cancel/ })).toHaveCount(0);
		await expectBackCalls(request, id, 1);
		await release(request, id);
		await expect(heading(page)).toHaveText(snapshotRepo(id));
		await expect(heading(page)).toBeFocused();
	});

	test("is also announced in English", async ({ page }) => {
		await openHydrated(page, path(snapshotIdFor("0009")));
		await chooseLanguage(page, "English");
		await expect(heading(page)).toHaveText("Loading snapshot");
		await expect(main(page)).toContainText(
			"Checking the snapshot… This may take up to 30 seconds.",
		);
	});
});

test.describe("keyboard and reflow", () => {
	test("the actions are reached in order and the analysis starts with Enter", async ({ page }) => {
		const id = await openSnapshot(page, "0001");
		await expect(heading(page)).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(
			page.getByRole("link", { name: "Analyser l'état actuel de ce dépôt" }),
		).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(page.getByRole("link", { name: "Analyser un autre dépôt" })).toBeFocused();
		await page.keyboard.press("Shift+Tab");
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(`/analyze?repo=${snapshotRepo(id)}`);
	});

	test("the actions are at least 48 px high, and the links 24 px", async ({ page }) => {
		const id = await openSnapshot(page, "0001");
		await expect(heading(page)).toHaveText(snapshotRepo(id));
		const action = page.getByRole("link", { name: "Analyser l'état actuel de ce dépôt" });
		expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(48);
		for (const name of ["Analyser un autre dépôt", /Demander le retrait/]) {
			expect((await page.getByRole("link", { name }).boundingBox())!.height).toBeGreaterThanOrEqual(
				24,
			);
		}
		await openSnapshot(page, "0007");
		const retry = page.getByRole("button", { name: "Réessayer" });
		expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(48);
	});

	for (const [language, scenarios] of [
		["Français", ["0001", "0002", "0004", "0005", "0006", "0007", "0009"]],
		["English", ["0001", "0002", "0004", "0005", "0006", "0007", "0009"]],
	] as const) {
		test(`fits 320 px without horizontal scroll, in ${language}`, async ({ page }) => {
			await page.setViewportSize({ width: 320, height: 640 });
			for (const scenario of scenarios) {
				await openSnapshot(page, scenario);
				if (language === "English") await chooseLanguage(page, "English");
				await expect(heading(page)).toBeVisible();
				if (scenario === "0001") {
					await expect(page.getByRole("link", { name: /removal@example\.test/ })).toBeVisible();
				}
				expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
			}
		});
	}
});
