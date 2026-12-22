import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { I18nProvider } from "../i18n/context";
import type { Locale } from "../i18n/locale";
import { SiteHeader } from "./site-header";

const render = (locale: Locale) =>
	renderToStaticMarkup(
		<I18nProvider detected={locale}>
			<SiteHeader />
		</I18nProvider>,
	);

test.each([
	["en", "Language"],
	["fr", "Langue"],
] as const)("names the group and marks the active option (%s)", (locale, group) => {
	const html = render(locale);
	expect(html).toContain(`role="group" aria-label="${group}"`);
	expect(html.match(/aria-current="true"/g)).toHaveLength(1);
	expect(html).toContain(`lang="${locale}" translate="no" aria-current="true"`);
});

test("writes each language in itself and announces nothing before a choice", () => {
	const html = render("fr");
	expect(html).toMatch(/lang="en"[^>]*>English</);
	expect(html).toMatch(/lang="fr"[^>]*>Français</);
	expect(html).toContain('<p role="status" class="sr-only"></p>');
});

test("shows a 28 px decorative mark beside the visible word", () => {
	const html = render("en");
	expect(html).toContain(`<img src="/mark-dark.svg" alt="" width="28" height="28"/>`);
	expect(html).toContain(`media="(prefers-color-scheme: light)"`);
});
