import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { Alert, BUTTON, FIELD, LINK, SECONDARY_BUTTON, type Tone } from "./ui.tsx";

const TONES: Tone[] = ["success", "warning", "error", "limit", "information"];

test.each(TONES)(
	"the %s alert has a shape hidden from assistive technology and a written title",
	(tone) => {
		const html = renderToStaticMarkup(
			<Alert tone={tone} title="State in words">
				Details
			</Alert>,
		);
		expect(html).toMatch(/<svg aria-hidden="true"/);
		expect(html).toContain("State in words</h2>");
		expect(html).not.toContain("<title>");
	},
);

const html = (tone: Tone) => renderToStaticMarkup(<Alert tone={tone} title="t" />);

test("each state has its own shape and its own tokens", () => {
	const shapes = TONES.map((tone) =>
		/<svg.*?<\/svg>/.exec(html(tone))![0].replace(/class="[^"]*"/, ""),
	);
	expect(new Set(shapes).size).toBe(TONES.length);
	for (const tone of ["success", "warning", "limit"] as const) {
		const token = tone;
		expect(html(tone)).toContain(`border-${token} bg-${token}-subtle`);
	}
	expect(html("error")).toContain("border-destructive bg-destructive-subtle");
});

test("controls keep a 44 px target and ease colours only without a reduced-motion request", () => {
	expect(BUTTON).toContain("min-h-12");
	expect(SECONDARY_BUTTON).toContain("min-h-12");
	expect(FIELD).toContain("min-h-12");
	expect(LINK).toContain("min-h-11");
	for (const classes of [BUTTON, SECONDARY_BUTTON, FIELD, LINK]) {
		expect(classes).not.toMatch(/(^|\s)(transition|duration-\d+|animate-)/);
		expect(classes).toContain("motion-safe:transition-colors");
	}
});

test.each(["ui.tsx", "repository-form.tsx", "view-tabs.tsx", "node-search.tsx", "site-footer.tsx"])(
	"%s holds no colour value, only tokens",
	(file) => {
		const source = readFileSync(new URL(file, import.meta.url), "utf8");
		expect(source).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|\b(?:bg|text|border)-\[/i);
	},
);
