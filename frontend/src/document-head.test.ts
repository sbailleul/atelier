import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { BROWSER_COLORS } from "./document-head";

const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
const read = (path: string) => readFileSync(new URL(path, import.meta.url));

test("theme-color follows the background of each theme", () => {
	for (const { content } of BROWSER_COLORS) {
		expect(css).toContain(`--color-background: ${content};`);
	}
});

test.each([
	["chara-favicon.svg", "favicon.svg"],
	["chara-marque-sombre.svg", "mark-dark.svg"],
	["chara-marque-claire.svg", "mark-light.svg"],
])("docs/design/%s and public/%s are identical (copy with pnpm icons)", (source, copy) => {
	expect(read(`../public/${copy}`).equals(read(`../../docs/design/${source}`))).toBe(true);
});

test("the touch icon is an opaque 180 px square", () => {
	const png = read("../public/apple-touch-icon.png");
	expect(png.readUInt32BE(16)).toBe(180);
	expect(png.readUInt32BE(20)).toBe(180);
	// IHDR colour type 2 = RGB, without an alpha channel.
	expect(png[25]).toBe(2);
});
