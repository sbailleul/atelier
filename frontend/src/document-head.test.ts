import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { BROWSER_COLORS } from "./document-head";

const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

test("theme-color follows the background of each theme", () => {
	for (const { content } of BROWSER_COLORS) {
		expect(css).toContain(`--color-background: ${content};`);
	}
});
