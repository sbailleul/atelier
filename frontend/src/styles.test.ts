import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

const tokens = (block: string) =>
	Object.fromEntries(
		[...block.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2]]),
	);

const themeBlock = css.slice(css.indexOf("@theme {"), css.indexOf("@layer base"));
const lightBlock = css.slice(css.indexOf("@media (prefers-color-scheme: light)"));
const dark = tokens(themeBlock);
const light = { ...dark, ...tokens(lightBlock) };

const luminance = (hex: string) => {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
	const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
	return (hi! + 0.05) / (lo! + 0.05);
};

// [foreground, background, threshold]: docs/design/identite-chara.md § 1.4.
const pairs: [string, string, number][] = [
	["foreground", "background", 4.5],
	["foreground", "card", 4.5],
	["muted-foreground", "background", 4.5],
	["muted-foreground", "card", 4.5],
	["muted-foreground", "muted", 4.5],
	["primary", "background", 4.5],
	["primary-foreground", "primary", 4.5],
	["primary-foreground", "primary-hover", 4.5],
	["input", "background", 3],
	["input", "card", 3],
	["edge", "background", 3],
	["ring", "background", 3],
	["star", "background", 3],
	["star", "card", 3],
	["success", "background", 4.5],
	["success", "success-subtle", 4.5],
	["warning", "background", 4.5],
	["warning", "warning-subtle", 4.5],
	["destructive", "background", 4.5],
	["destructive", "destructive-subtle", 4.5],
	["limit", "background", 4.5],
	["limit", "limit-subtle", 4.5],
	["foreground", "warning-subtle", 4.5],
	["foreground", "destructive-subtle", 4.5],
	["foreground", "limit-subtle", 4.5],
	["foreground", "success-subtle", 4.5],
];

test.each([
	["dark", dark],
	["light", light],
] as const)("keeps the WCAG AA contrasts in the %s theme", (_name, theme) => {
	for (const [fg, bg, min] of pairs) {
		expect(ratio(theme[fg]!, theme[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
	}
});

test("is dark by default and light on request", () => {
	expect(css).toContain("color-scheme: dark light");
	expect(dark.background).toBe("#070b18");
	expect(light.background).toBe("#f5f8fd");
	expect(css).toContain("--animate-twinkle:");
});
