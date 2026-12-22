import { readFileSync } from "node:fs";

import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { Announcer } from "../i18n/announcer";
import { I18nProvider } from "../i18n/context";
import { FailurePage } from "./failure-page.tsx";
import { PendingPage } from "./pending-page.tsx";
import { Sky } from "./sky.tsx";
import { SnapshotFailurePage } from "./snapshot-failure-page.tsx";
import { SnapshotPendingPage } from "./snapshot-pending-page.tsx";

const render = (node: ReactNode) =>
	renderToStaticMarkup(
		<I18nProvider detected="en">
			<Announcer>{node}</Announcer>
		</I18nProvider>,
	);

const nothing = () => {};

test("the sky is decorative: hidden from assistive technology, no text, no title", () => {
	const html = renderToStaticMarkup(<Sky />);
	expect(html).toMatch(/^<div aria-hidden="true"/);
	expect(html).not.toMatch(/<title|<text|alt=/);
	expect(html).toContain("fill-star");
	expect(html).toContain("stroke-snow/8");
});

test("the star stays still on an error page and twinkles only with motion on a pending one", () => {
	expect(renderToStaticMarkup(<Sky />)).not.toContain("animate-twinkle");
	const twinkling = renderToStaticMarkup(<Sky twinkle />);
	expect(twinkling).toContain("motion-safe:animate-twinkle");
	expect(twinkling).not.toMatch(/(^|[\s"])animate-twinkle/);
});

// Not found and crash hold a `Link`: they need a router, so only their source is checked below.
const screens: [string, ReactNode][] = [
	["failure", <FailurePage key="f" kind="busy" repo="o/r" initialUrl="" onSubmit={nothing} />],
	["snapshot failure", <SnapshotFailurePage key="s" kind="failed" />],
	["pending", <PendingPage key="p" repo="o/r" onCancel={nothing} />],
	["snapshot pending", <SnapshotPendingPage key="q" />],
];

test.each(screens)("the %s page puts the sky before its title, the only h1", (_, node) => {
	const html = render(node);
	const sky = html.indexOf('<div aria-hidden="true"');
	expect(sky).toBeGreaterThan(-1);
	expect(sky).toBeLessThan(html.indexOf("<h1"));
	expect(html.match(/<h1/g)).toHaveLength(1);
	expect(html).toMatch(/<h1[^>]*tabindex="-1"/);
});

test.each([
	"sky.tsx",
	"failure-page.tsx",
	"not-found-page.tsx",
	"crash-page.tsx",
	"pending-page.tsx",
	"snapshot-failure-page.tsx",
	"snapshot-pending-page.tsx",
])("%s holds no colour value, only tokens", (file) => {
	const source = readFileSync(new URL(file, import.meta.url), "utf8");
	expect(source).not.toMatch(
		/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|\b(?:bg|text|border|fill|stroke)-\[/i,
	);
});
