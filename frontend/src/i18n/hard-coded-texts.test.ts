/// <reference types="node" />
/**
 * No visible or accessible text outside the dictionaries (ADR 0008). `react/jsx-no-literals` of
 * oxlint only sees a literal written directly; this walks the syntax tree of every source file for
 * the strings hidden in an expression: condition, concatenation, template, attribute between braces,
 * announcement or DOM property.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { expect, test } from "vitest";

/** The product name, never translated. */
const ALLOWED = new Set(["atelier"]);

/** Attributes and properties whose value is read or shown. */
const TEXT_ATTRIBUTES = new Set([
	"alt",
	"aria-description",
	"aria-label",
	"aria-placeholder",
	"aria-roledescription",
	"aria-valuetext",
	"label",
	"placeholder",
	"title",
]);
const TEXT_PROPERTIES = new Set(["textContent", "innerText", "ariaLabel", "title"]);

/** Dictionaries, test data and generated code. */
const EXCLUDED =
	/(\.test\.tsx?|^i18n\/(en|fr|locale)\.ts|^analysis\/fixtures\.ts|^graph\/synthetic-graph\.ts|^routeTree\.gen\.ts)$/;

/** The strings an expression can evaluate to, without following calls and variables. */
function literals(node: ts.Expression): string[] {
	if (ts.isStringLiteralLike(node)) return [node.text];
	if (ts.isTemplateExpression(node)) {
		return [
			node.head.text,
			...node.templateSpans.flatMap((span) => [...literals(span.expression), span.literal.text]),
		];
	}
	if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
		return literals(node.expression);
	}
	if (ts.isConditionalExpression(node)) {
		return [...literals(node.whenTrue), ...literals(node.whenFalse)];
	}
	if (ts.isBinaryExpression(node)) {
		const operator = node.operatorToken.kind;
		// The left side of `&&` is a condition, not what is written.
		if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return literals(node.right);
		const joins = [
			ts.SyntaxKind.PlusToken,
			ts.SyntaxKind.BarBarToken,
			ts.SyntaxKind.QuestionQuestionToken,
		];
		return joins.includes(operator) ? [...literals(node.left), ...literals(node.right)] : [];
	}
	if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(literals);
	return [];
}

function written(node: ts.Node): string[] {
	if (ts.isJsxText(node)) return [node.text];
	if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) {
		return literals(node.expression);
	}
	if (ts.isJsxAttribute(node) && TEXT_ATTRIBUTES.has(node.name.getText())) {
		const value = node.initializer;
		if (!value) return [];
		if (ts.isStringLiteral(value)) return [value.text];
		return ts.isJsxExpression(value) && value.expression ? literals(value.expression) : [];
	}
	// Spread attributes: `{ "aria-label": "…" }`.
	if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name)) {
		return TEXT_ATTRIBUTES.has(node.name.text) ? literals(node.initializer) : [];
	}
	if (ts.isCallExpression(node)) {
		const callee = node.expression.getText();
		if (/(^|\.)announce\w*$/.test(callee)) return node.arguments.flatMap(literals);
		if (callee.endsWith(".setAttribute")) {
			const [name, value] = node.arguments;
			const named = name && ts.isStringLiteral(name) && TEXT_ATTRIBUTES.has(name.text);
			return named && value ? literals(value) : [];
		}
	}
	if (
		ts.isBinaryExpression(node) &&
		node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
		ts.isPropertyAccessExpression(node.left) &&
		TEXT_PROPERTIES.has(node.left.name.text)
	) {
		return literals(node.right);
	}
	return [];
}

/** The texts with a letter that `source` writes by itself. */
function hardCoded(file: string, source: string): string[] {
	const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
	const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
	const found: string[] = [];
	const visit = (node: ts.Node) => {
		for (const text of written(node)) {
			if (/\p{L}/u.test(text) && !ALLOWED.has(text.trim())) found.push(`${file}: ${text.trim()}`);
		}
		ts.forEachChild(node, visit);
	};
	visit(tree);
	return found;
}

test.each([
	['<p>{ready ? "Ready" : t.wait}</p>', "Ready"],
	['<p>{ready && "Ready"}</p>', "Ready"],
	['<p>{name ?? "Unknown"}</p>', "Unknown"],
	["<p>{`Branch ${branch}`}</p>", "Branch"],
	['<button aria-label={"Close"} />', "Close"],
	['<button aria-label={open ? t.a : "Open"} />', "Open"],
	["<Alert title={`Error ${code}`} />", "Error"],
	["<p>Hello</p>", "Hello"],
	['<input {...{ "aria-label": "Search" }} />', "Search"],
	['announce("Graph ready.")', "Graph ready."],
	['element.textContent = "Done"', "Done"],
	['element.setAttribute("aria-label", "Zoom")', "Zoom"],
])("finds the text of %s", (source, text) => {
	expect(hardCoded("sample.tsx", source)).toEqual([`sample.tsx: ${text}`]);
});

test("leaves class names, keys and symbols alone", () => {
	const source = `<div className={open ? "a" : "b"} data-x="y" key={\`\${id}-k\`}>{"←"} · {t.x}</div>`;
	expect(hardCoded("sample.tsx", source)).toEqual([]);
});

const root = fileURLToPath(new URL("..", import.meta.url));
const sources = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(
	(file) => /\.tsx?$/.test(file) && !EXCLUDED.test(file),
);

test("reads every source file, the graph included", () => {
	expect(sources).toContain("graph/graph-panel.tsx");
	expect(sources).toContain("graph/node-text.ts");
	expect(sources).toContain("routes/analyze.tsx");
});

test("no source file writes a text of its own", () => {
	const found = sources.flatMap((file) => hardCoded(file, readFileSync(`${root}/${file}`, "utf8")));
	expect(found).toEqual([]);
});
