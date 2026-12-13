/** Sharing a result: the button, the panel and the creation of a link, with a fake back. */
import { expect, type Page, test } from "@playwright/test";

import { announcement, expectBackCalls, heading, release, repoFor } from "./analysis-helpers.ts";
import { chooseLanguage, openHydrated, tab, watchConsole } from "./helpers.ts";
import { analysisIdOf, snapshotIdOf } from "./share-scenarios.ts";

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

const toggle = (page: Page) => page.getByRole("button", { name: /^(Partager|Share)$/ });
const create = (page: Page) => page.getByRole("button", { name: "Créer le lien" });
const copy = (page: Page) => page.getByRole("button", { name: "Copier le lien" });
const field = (page: Page) => page.getByRole("textbox", { name: "Lien de partage" });
const main = (page: Page) => page.getByRole("main");

/** Opens the result of a scenario and unfolds the panel. */
async function openPanel(page: Page, scenario: string) {
	const repo = repoFor(scenario);
	await openHydrated(page, `/analyze?repo=${repo}`);
	await expect(heading(page)).toHaveText(repo);
	await toggle(page).click();
	return { repo, analysisId: analysisIdOf(repo)! };
}

test.describe("the button", () => {
	test("is folded by default, on the line of the link to another repository", async ({ page }) => {
		const messages = watchConsole(page);
		const repo = repoFor("share");
		await openHydrated(page, `/analyze?repo=${repo}`);
		await expect(heading(page)).toHaveText(repo);
		await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
		await expect(create(page)).toHaveCount(0);
		const another = page.getByRole("link", { name: "Analyser un autre dépôt" });
		const [a, b] = await Promise.all([another.boundingBox(), toggle(page).boundingBox()]);
		// Same line at the width of the desktop project.
		expect(
			Math.abs((a?.y ?? 0) + (a?.height ?? 0) / 2 - ((b?.y ?? 0) + (b?.height ?? 0) / 2)),
		).toBeLessThan(12);
		expect(b?.height).toBeGreaterThanOrEqual(48);
		await toggle(page).click();
		await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
		await expect(create(page)).toBeVisible();
		// Unfolding leaves the focus on the button.
		await expect(toggle(page)).toBeFocused();
		await expect(main(page)).toContainText(
			"Toute personne qui a le lien pourra voir ce résultat, sans compte, pendant 90 jours et tant que les dépôts lus restent publics. Vous ne pourrez pas le supprimer.",
		);
		expect(messages).toEqual([]);
	});

	test("is reached and unfolded with the keyboard", async ({ page }) => {
		const repo = repoFor("share");
		await openHydrated(page, `/analyze?repo=${repo}`);
		await expect(heading(page)).toHaveText(repo);
		await page.getByRole("link", { name: "Analyser un autre dépôt" }).focus();
		await page.keyboard.press("Tab");
		await expect(toggle(page)).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(create(page)).toBeVisible();
		await page.keyboard.press("Tab");
		await expect(create(page)).toBeFocused();
	});

	test("is shown with a partial result, which the panel says", async ({ page }) => {
		await openPanel(page, "share-partial");
		await expect(page.getByRole("heading", { level: 2, name: "Résultat partiel" })).toBeVisible();
		await expect(main(page)).toContainText(
			"Vous ne pourrez pas le supprimer. Le lien montrera ce résultat partiel tel quel.",
		);
		// Just below the line, before the warning.
		const panel = await create(page).evaluate((button) => button.parentElement?.id);
		const order = await page.evaluate((id) => {
			const panelNode = document.getElementById(id ?? "");
			const warning = [...document.querySelectorAll("h2")].find(
				(h) => h.textContent === "Résultat partiel",
			);
			return panelNode && warning
				? Boolean(panelNode.compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING)
				: undefined;
		}, panel);
		expect(order).toBe(true);
	});

	test("is absent without analysisId, while waiting and on an error", async ({ page, request }) => {
		const plain = repoFor("plain");
		await openHydrated(page, `/analyze?repo=${plain}`);
		await expect(heading(page)).toHaveText(plain);
		await expect(toggle(page)).toHaveCount(0);
		await expect(page.getByRole("button", { name: /Partager|Share/ })).toHaveCount(0);

		const held = repoFor("held");
		await openHydrated(page, `/analyze?repo=${held}`);
		await expect(page.getByRole("button", { name: "Annuler" })).toBeVisible();
		await expect(toggle(page)).toHaveCount(0);
		await release(request, held);

		await openHydrated(page, `/analyze?repo=${repoFor("missing")}`);
		await expect(heading(page)).toHaveText("Dépôt inaccessible");
		await expect(toggle(page)).toHaveCount(0);
	});

	test("is absent on a snapshot, which is already the link", async ({ page }) => {
		const repo = repoFor("share");
		const id = snapshotIdOf(analysisIdOf(repo)!);
		await openHydrated(page, `/s/${id}`);
		await expect(page.getByRole("heading", { level: 2, name: "Instantané" })).toBeVisible();
		await expect(toggle(page)).toHaveCount(0);
	});

	test("folding keeps the link; changing view or language keeps it too", async ({ page }) => {
		const { repo } = await openPanel(page, "share");
		await create(page).click();
		await expect(field(page)).toBeVisible();
		const link = await field(page).inputValue();
		await toggle(page).click();
		await expect(field(page)).toBeHidden();
		await tab(page, "Liste").click();
		await chooseLanguage(page, "English");
		await expect(toggle(page)).toHaveText("Share");
		await expect(field(page)).toBeHidden();
		await toggle(page).click();
		await expect(page.getByRole("textbox", { name: "Share link" })).toHaveValue(link);
		await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();
		await expect(main(page)).toContainText(
			"Anyone with this link can view it. Available until Mar 10, 2027, as long as the repositories read remain public.",
		);
		await expect(heading(page)).toHaveText(repo);
	});

	test("starts again after leaving the page", async ({ page }) => {
		await openPanel(page, "share");
		await create(page).click();
		await expect(field(page)).toBeVisible();
		await page.getByRole("link", { name: "Analyser un autre dépôt" }).click();
		// The page has left the screen, not only the address.
		await expect(heading(page)).toHaveText("Comprendre les workflows d'un dépôt");
		await page.goBack();
		await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
		await toggle(page).click();
		await expect(create(page)).toBeVisible();
	});
});

test.describe("creating the link", () => {
	test("one call for two activations, the focus goes to the copy, announcements", async ({
		page,
		request,
	}) => {
		const messages = watchConsole(page);
		const { analysisId } = await openPanel(page, "share-slow");
		await create(page).focus();
		await page.keyboard.press("Enter");
		const busy = page.getByRole("button", { name: "Création du lien…" });
		await expect(busy).toHaveAttribute("aria-disabled", "true");
		// Not `disabled`: it keeps the focus.
		await expect(busy).toBeFocused();
		await expect(announcement(page)).toHaveText("Création du lien en cours.");
		await page.keyboard.press("Enter");
		// A third activation with the mouse: forced, as a disabled look does not stop a click.
		await busy.click({ force: true });
		await expectBackCalls(request, analysisId, 1);
		await release(request, analysisId);
		await expect(copy(page)).toBeFocused();
		await expect(create(page)).toHaveCount(0);
		await expect(announcement(page)).toHaveText("Lien prêt.");
		await expectBackCalls(request, analysisId, 1);
		expect(messages).toEqual([]);
	});

	test("the field holds the absolute address, read only, described by the reminder", async ({
		page,
		baseURL,
	}) => {
		const { analysisId } = await openPanel(page, "share");
		await create(page).click();
		await expect(field(page)).toHaveValue(`${baseURL}/s/${snapshotIdOf(analysisId)}`);
		await expect(field(page)).toHaveAttribute("readonly", "");
		await expect(field(page)).toHaveAccessibleDescription(
			"Visible par toute personne qui a ce lien. Disponible jusqu'au 10 mars 2027, tant que les dépôts lus restent publics.",
		);
		await expect(page.getByRole("heading", { level: 2 }).filter({ hasText: "lien" })).toHaveCount(
			0,
		);
		const box = await field(page).boundingBox();
		expect(box?.height).toBeGreaterThanOrEqual(48);
		expect(await field(page).evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
		// The content is selected when the field takes the focus.
		await field(page).focus();
		expect(
			await field(page).evaluate((el: HTMLInputElement) => [
				el.selectionStart,
				el.selectionEnd,
				el.value.length,
			]),
		).toEqual([
			0,
			`${baseURL}/s/${snapshotIdOf(analysisId)}`.length,
			`${baseURL}/s/${snapshotIdOf(analysisId)}`.length,
		]);
	});

	test("a link already created (200) looks like a new one", async ({ page, baseURL }) => {
		const { analysisId } = await openPanel(page, "share-again");
		await create(page).click();
		await expect(field(page)).toHaveValue(`${baseURL}/s/${snapshotIdOf(analysisId)}`);
		await expect(copy(page)).toBeFocused();
	});

	test("opens the snapshot in a new tab and leaves the result where it is", async ({
		page,
		context,
	}) => {
		const { repo } = await openPanel(page, "share");
		await create(page).click();
		const open = page.getByRole("link", { name: "Ouvrir l'instantané (nouvel onglet)" });
		await expect(open).toHaveAttribute("target", "_blank");
		await expect(open).toHaveAttribute("rel", /noreferrer/);
		const [popup] = await Promise.all([context.waitForEvent("page"), open.click()]);
		await expect(popup.getByRole("heading", { level: 2, name: "Instantané" })).toBeVisible();
		await expect(heading(page)).toHaveText(repo);
		await expect(field(page)).toBeVisible();
	});

	test("the texts in English", async ({ page }) => {
		await openHydrated(page, `/analyze?repo=${repoFor("share")}`);
		await chooseLanguage(page, "English");
		await toggle(page).click();
		await expect(main(page)).toContainText(
			"Anyone with the link will be able to view this result, without an account, for 90 days and as long as the repositories read remain public. You will not be able to delete it.",
		);
		await page.getByRole("button", { name: "Create link" }).click();
		await expect(page.getByRole("link", { name: "Open snapshot (new tab)" })).toBeVisible();
		await expect(announcement(page)).toHaveText("Link ready.");
	});
});

test.describe("copying the link", () => {
	test("puts the absolute address in the clipboard, says so, and says it again", async ({
		page,
		context,
		baseURL,
	}) => {
		await context.grantPermissions(["clipboard-read", "clipboard-write"]);
		const { analysisId } = await openPanel(page, "share");
		await create(page).click();
		await copy(page).click();
		const link = `${baseURL}/s/${snapshotIdOf(analysisId)}`;
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
		await expect(page.getByText("Lien copié.", { exact: true }).first()).toBeVisible();
		await expect(announcement(page)).toHaveText("Lien copié.");
		// The button keeps its label, and the focus.
		await expect(copy(page)).toBeFocused();
		const before = await announcement(page).evaluate((node) => node.textContent);
		await copy(page).click();
		// Another text for the live region, so that it is read again.
		await expect
			.poll(() => announcement(page).evaluate((node) => node.textContent))
			.not.toBe(before);
		await expect(announcement(page)).toHaveText("Lien copié.");
	});

	test("refused: the field has the focus and its content is selected", async ({ page }) => {
		await page.addInitScript(() => {
			Object.defineProperty(navigator, "clipboard", {
				value: { writeText: () => Promise.reject(new DOMException("denied", "NotAllowedError")) },
			});
		});
		await openPanel(page, "share");
		await create(page).click();
		await copy(page).click();
		const message = "Copie impossible. Le lien est sélectionné : copiez-le à la main.";
		await expect(main(page)).toContainText(message);
		await expect(announcement(page)).toHaveText(message);
		await expect(field(page)).toBeFocused();
		expect(
			await field(page).evaluate(
				(el: HTMLInputElement) => el.selectionEnd === el.value.length && el.selectionStart === 0,
			),
		).toBe(true);
	});

	test("absent clipboard is the same failure", async ({ page }) => {
		await page.addInitScript(() => {
			Object.defineProperty(navigator, "clipboard", { value: undefined });
		});
		await openPanel(page, "share");
		await create(page).click();
		await copy(page).click();
		await expect(field(page)).toBeFocused();
		await expect(announcement(page)).toHaveText(
			"Copie impossible. Le lien est sélectionné : copiez-le à la main.",
		);
	});
});

test.describe("when the link is not created", () => {
	test("an error: the result stays, the button keeps the focus, nothing runs by itself", async ({
		page,
		request,
	}) => {
		const { analysisId } = await openPanel(page, "share-error");
		await create(page).focus();
		await page.keyboard.press("Enter");
		const alert = main(page).getByRole("heading", { level: 2, name: "Le lien n'a pas été créé" });
		await expect(alert).toBeVisible();
		await expect(main(page)).toContainText(
			"Réessayez dans quelques instants. Le résultat reste affiché.",
		);
		await expect(announcement(page)).toHaveText(
			"Le lien n'a pas été créé. Réessayez dans quelques instants. Le résultat reste affiché.",
		);
		const retry = page.getByRole("button", { name: "Réessayer" });
		await expect(retry).toBeFocused();
		// The conditions come before the button.
		await expect(main(page)).toContainText("Vous ne pourrez pas le supprimer.");
		await expect(page.getByRole("tab", { name: "Graphe" })).toBeVisible();
		await expectBackCalls(request, analysisId, 1);
		// No automatic retry.
		await page.waitForTimeout(500);
		await expectBackCalls(request, analysisId, 1);
	});

	test("an error, then the retry gives the link", async ({ page, request }) => {
		const { analysisId } = await openPanel(page, "share-flaky");
		await create(page).click();
		await page.getByRole("button", { name: "Réessayer" }).click();
		await expect(field(page)).toBeVisible();
		await expect(copy(page)).toBeFocused();
		await expect(main(page).getByRole("heading", { name: "Le lien n'a pas été créé" })).toHaveCount(
			0,
		);
		await expectBackCalls(request, analysisId, 2);
	});

	for (const [name, scenario] of [
		["no answer", "share-drop"],
		["a code this front does not know", "share-novel"],
	]) {
		test(`${name} is an error`, async ({ page }) => {
			await openPanel(page, scenario!);
			await create(page).click();
			await expect(
				main(page).getByRole("heading", { level: 2, name: "Le lien n'a pas été créé" }),
			).toBeVisible();
			await expect(page.getByRole("button", { name: "Réessayer" })).toBeFocused();
		});
	}

	test("the limit gives the time of the day", async ({ page, request }) => {
		await page.clock.setFixedTime(new Date("2026-12-13T10:00:00+01:00"));
		const { analysisId } = await openPanel(page, "share-limited");
		await create(page).click();
		await expect(
			main(page).getByRole("heading", { level: 2, name: "Limite de liens atteinte" }),
		).toBeVisible();
		await expect(main(page)).toContainText(
			"Vous pourrez créer un lien après 10:06 (heure locale).",
		);
		await expect(announcement(page)).toHaveText(
			"Limite de liens atteinte. Vous pourrez créer un lien après 10:06 (heure locale).",
		);
		// Active before the time given, no countdown.
		const retry = page.getByRole("button", { name: "Réessayer" });
		await expect(retry).toBeFocused();
		await expect(retry).not.toHaveAttribute("aria-disabled", "true");
		await expectBackCalls(request, analysisId, 1);
		await retry.click();
		await expectBackCalls(request, analysisId, 2);
	});

	test("the limit gives the date first when it is another day", async ({ page }) => {
		await page.clock.setFixedTime(new Date("2026-12-13T10:00:00+01:00"));
		await openPanel(page, "share-limited-late");
		await create(page).click();
		await expect(main(page)).toContainText(
			/Vous pourrez créer un lien après 14 déc\. 2026.* 11:00 \(heure locale\)\./,
		);
	});

	test("the limit without a time says to try later", async ({ page }) => {
		await openPanel(page, "share-limited-bare");
		await create(page).click();
		await expect(main(page)).toContainText("Réessayez plus tard.");
		await expect(main(page)).not.toContainText("heure locale");
	});

	test("full storage: no time, existing links still work", async ({ page }) => {
		await openPanel(page, "share-full");
		await create(page).click();
		await expect(
			main(page).getByRole("heading", { level: 2, name: "Aucun nouveau lien pour le moment" }),
		).toBeVisible();
		await expect(main(page)).toContainText(
			"Le service n'a plus de place pour de nouveaux liens. Les liens existants fonctionnent toujours.",
		);
		await expect(main(page)).not.toContainText("heure locale");
		await expect(page.getByRole("button", { name: "Réessayer" })).toBeFocused();
	});

	test("an expired result runs the analysis again, and the panel starts again", async ({
		page,
		request,
	}) => {
		const { repo, analysisId } = await openPanel(page, "share-expired");
		await create(page).click();
		await expect(
			main(page).getByRole("heading", { level: 2, name: "Ce résultat ne peut plus être partagé" }),
		).toBeVisible();
		await expect(main(page)).toContainText(
			"Relancez l'analyse, puis créez le lien : le résultat peut différer, et la relance compte dans la limite d'analyses.",
		);
		await expect(create(page)).toHaveCount(0);
		await expectBackCalls(request, repo, 1);
		await page.getByRole("button", { name: "Relancer l'analyse" }).click();
		// The result is replaced by the new analysis, once it is back.
		await expectBackCalls(request, repo, 2);
		await expect(heading(page)).toHaveText(repo);
		await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
		await toggle(page).click();
		await expect(create(page)).toBeVisible();
		await expectBackCalls(request, analysisId, 1);
	});
});

test.describe("small screens", () => {
	for (const [language, name] of [
		["Français", "Créer le lien"],
		["English", "Create link"],
	] as const) {
		test(`320 px in ${language}: no horizontal scroll, with the link and a failure`, async ({
			page,
		}) => {
			await page.setViewportSize({ width: 320, height: 640 });
			const repo = repoFor("share");
			await openHydrated(page, `/analyze?repo=${repo}`);
			await chooseLanguage(page, language);
			await toggle(page).click();
			const noScroll = () =>
				page.evaluate(
					() => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
				);
			expect(await noScroll()).toBe(true);
			await page.getByRole("button", { name }).click();
			await expect(page.getByRole("textbox")).toBeVisible();
			expect(await noScroll()).toBe(true);
		});
	}

	test("320 px: a failure fits too", async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await openPanel(page, "share-expired");
		await create(page).click();
		await expect(page.getByRole("button", { name: "Relancer l'analyse" })).toBeVisible();
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
			),
		).toBe(true);
	});
});
