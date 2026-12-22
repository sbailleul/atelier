// Regenerates favicon.ico and apple-touch-icon.png from docs/design/chara-favicon.svg, with the
// Chromium that Playwright already provides (no tool to install on the host):
//   docker compose run --rm dev sh -c "cd frontend && pnpm icons"
// It also copies the brand SVGs from docs/design/ to public/ (src/document-head.test.ts checks
// that the copies stay identical).
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";

import { chromium } from "@playwright/test";

const design = new URL("../../docs/design/", import.meta.url);
const pub = new URL("../public/", import.meta.url);

// The night background of the tile (`--color-background`, dark theme).
const NIGHT = "#070b18";

for (const [from, to] of [
	["chara-favicon.svg", "favicon.svg"],
	["chara-marque-sombre.svg", "mark-dark.svg"],
	["chara-marque-claire.svg", "mark-light.svg"],
]) {
	copyFileSync(new URL(from, design), new URL(to, pub));
}

const svg = readFileSync(new URL("chara-favicon.svg", design), "utf8");
const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

const browser = await chromium.launch();
const page = await browser.newPage();

/** PNG of the favicon at `size` px; `background` makes it opaque (no transparent corner). */
async function render(size, background) {
	await page.setViewportSize({ width: size, height: size });
	await page.setContent(
		`<style>html,body{margin:0;background:${background ?? "transparent"}}img{display:block}</style>` +
			`<img src="${dataUrl}" width="${size}" height="${size}">`,
	);
	return page.screenshot({ omitBackground: background === undefined });
}

// ICO holding PNG images (supported since Windows Vista and by every browser).
function ico(images) {
	const header = Buffer.alloc(6 + 16 * images.length);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(images.length, 4);
	let offset = header.length;
	images.forEach(({ size, png }, i) => {
		const entry = 6 + 16 * i;
		header.writeUInt8(size, entry);
		header.writeUInt8(size, entry + 1);
		header.writeUInt16LE(1, entry + 4);
		header.writeUInt16LE(32, entry + 6);
		header.writeUInt32LE(png.length, entry + 8);
		header.writeUInt32LE(offset, entry + 12);
		offset += png.length;
	});
	return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

const sizes = [16, 32, 48];
const images = [];
for (const size of sizes) images.push({ size, png: await render(size) });
writeFileSync(new URL("favicon.ico", pub), ico(images));
// iOS fills transparency with black: the touch icon is a full opaque square.
writeFileSync(new URL("apple-touch-icon.png", pub), await render(180, NIGHT));

await browser.close();
