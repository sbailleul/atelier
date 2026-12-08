import { expect, test } from "vitest";

import { negotiateLocale } from "./locale.ts";

test.each([
	// No usable header: English.
	[undefined, "en"],
	["", "en"],
	["de", "en"],
	["*", "en"],
	// First supported language of the list.
	["fr", "fr"],
	["fr-CA", "fr"],
	["FR-fr", "fr"],
	["fr-FR,fr;q=0.9,en-US;q=0.8", "fr"],
	["de, fr, en", "fr"],
	["en-GB, fr", "en"],
	["de,fr;q=0.8", "fr"],
	// `q` decides before the position.
	["fr;q=0.2, en;q=0.9", "en"],
	["en;q=0.5, fr ; q=1.000", "fr"],
	// `q=0` refuses a language.
	["fr;q=0", "en"],
	["fr;q=0.000, de", "en"],
	["en;q=0, fr;q=0.1", "fr"],
	// Unreadable or hostile input.
	["fr;q=2", "en"],
	["fr;q=abc", "en"],
	["fr;level=1", "en"],
	[",,;;;=,", "en"],
	["french", "en"],
	["__proto__, constructor, toString", "en"],
	[`fr,${"x".repeat(100_000)}`, "en"],
])("without a cookie, %j gives %s", (header, expected) => {
	expect(negotiateLocale(undefined, header)).toBe(expected);
});

test("a manual choice wins over the browser", () => {
	expect(negotiateLocale("en", "fr")).toBe("en");
	expect(negotiateLocale("fr", "en")).toBe("fr");
	expect(negotiateLocale("fr", undefined)).toBe("fr");
});

test.each(["", "de", "FR", "fr-FR", "toString"])("ignores the cookie value %j", (cookie) => {
	expect(negotiateLocale(cookie, "fr")).toBe("fr");
	expect(negotiateLocale(cookie, undefined)).toBe("en");
});
