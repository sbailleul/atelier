import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { I18nProvider } from "../i18n/context";
import type { Locale } from "../i18n/locale";
import type { HealthStatus } from "../server/fetch-health";
import { HealthPage } from "./health-page";

const render = (locale: Locale, status: HealthStatus) =>
	renderToStaticMarkup(
		<I18nProvider detected={locale}>
			<HealthPage status={status} />
		</I18nProvider>,
	);

test("shows the API status in each language", () => {
	expect(render("en", "ok")).toContain(">API: ok</p>");
	expect(render("en", "unavailable")).toContain(">API: unavailable</p>");
	expect(render("fr", "ok")).toContain(">API : ok</p>");
	expect(render("fr", "unavailable")).toContain(">API : indisponible</p>");
});
