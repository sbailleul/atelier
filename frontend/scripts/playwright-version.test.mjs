// The browser of the development image must be the one of the installed Playwright.
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the development image installs the version of `@playwright/test`", () => {
	const { devDependencies } = JSON.parse(read("../package.json"));
	const image = /playwright@(\S+) install/.exec(read("../../docker/dev.Dockerfile"));
	expect(image?.[1]).toBe(devDependencies["@playwright/test"]);
});
