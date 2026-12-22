import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { indexAnalysis } from "../analysis/dependency-tree.ts";
import { limitedAnalysisOf } from "../analysis/fixtures.ts";
import { en } from "../i18n/en.ts";
import { cardClass, NodeLines } from "./node-card.tsx";
import { nodeText } from "./node-text.ts";

const analysis = limitedAnalysisOf("o/r");
const index = indexAnalysis(analysis);
const nodeOf = (id: string) => analysis.nodes.find((node) => node.id === id)!;
const textOf = (id: string) => nodeText(en, nodeOf(id), "o/r", index);
const lines = (id: string) =>
	renderToStaticMarkup(<NodeLines node={nodeOf(id)} text={textOf(id)} />);

test("a node carries a decorative star of 10 px, in front of its name", () => {
	const html = lines("partial");
	const name = textOf("partial").name;
	expect(nodeOf("partial").entrypoint).toBe(false);
	expect(html).toContain('data-star="node"');
	expect(html).toMatch(/<svg aria-hidden="true"[^>]*data-star="node"/);
	expect(html).toContain("size-2.5");
	expect(html.indexOf("data-star")).toBeLessThan(html.indexOf(name));
});

test("an entry point has the large star and the 3 px outline, the halo only when it was read", () => {
	expect(lines("ci")).toContain('data-star="entrypoint"');
	expect(lines("ci")).toContain("size-4.5");
	for (const id of ["ci", "nightly"]) {
		expect(nodeOf(id).entrypoint).toBe(true);
		expect(cardClass(nodeOf(id))).toContain("border-3");
	}
	expect(cardClass(nodeOf("ci"))).toContain("--color-star-glow");
	// Not analyzed: the dashes and the triangle say it, no halo.
	expect(cardClass(nodeOf("nightly"))).not.toContain("--color-star-glow");
	expect(cardClass(nodeOf("partial"))).not.toContain("--color-star-glow");
});

test("the star never replaces the text: the status stays written", () => {
	const status = textOf("nightly").status;
	expect(status).toBeTruthy();
	expect(lines("nightly")).toContain(status);
});
