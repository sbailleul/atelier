import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { Announcer } from "../i18n/announcer";
import { I18nProvider } from "../i18n/context";
import { HomePage } from "./home-page.tsx";

const html = renderToStaticMarkup(
	<I18nProvider detected="en">
		<Announcer>
			<HomePage initialUrl="" onSubmit={() => {}} />
		</Announcer>
	</I18nProvider>,
);

test("the home page puts its decorative sky before its title, the only h1", () => {
	const sky = html.indexOf('<div aria-hidden="true"');
	expect(sky).toBeGreaterThan(-1);
	expect(sky).toBeLessThan(html.indexOf("<h1"));
	expect(html.match(/<h1/g)).toHaveLength(1);
	expect(html).toContain("stroke-snow/8");
});

test("the entry point star twinkles only with motion", () => {
	expect(html).toContain("motion-safe:animate-twinkle");
	expect(html).not.toMatch(/(^|[\s"])animate-twinkle/);
});

test.each(["home-page.tsx", "share-link.tsx", "snapshot-actions.tsx"])(
	"%s holds no colour value, only tokens",
	(file) => {
		const source = readFileSync(new URL(file, import.meta.url), "utf8");
		expect(source).not.toMatch(
			/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|\b(?:bg|text|border|fill|stroke)-\[/i,
		);
	},
);
