/**
 * Guards of the generated client (ADR 0012): the back is called from the server of the front only,
 * never from the browser. This file is a test: orval's targeted `clean` leaves it alone.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { expect, test } from "vitest";

const SRC = join(import.meta.dirname, "..");
const ROOT = join(SRC, "..");

const files = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true, recursive: true })
		.filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
		.map((entry) => join(entry.parentPath, entry.name));

const isTest = (file: string) => /\.test\.tsx?$/.test(file);
const inServer = (file: string) => relative(join(SRC, "server"), file).startsWith("..") === false;
const withoutComments = (code: string) =>
	code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

type Import = { file: string; target: string; typeOnly: boolean };

const QUOTE = "[\"'`]";
const TARGET = `${QUOTE}([^\"'\`]+)${QUOTE}`;

/** Static imports and re-exports, dynamic imports and `require` (counted as value imports). */
function importsIn(code: string): Omit<Import, "file">[] {
	const found: Omit<Import, "file">[] = [];
	const clean = withoutComments(code);
	const from = new RegExp(`\\b(?:import|export)\\s+(type\\s+)?[^;]*?\\bfrom\\s*${TARGET}`, "g");
	for (const match of clean.matchAll(from)) {
		found.push({ target: match[2]!, typeOnly: match[1] !== undefined });
	}
	const calls = new RegExp(`\\b(?:import|require)\\s*\\(\\s*${TARGET}\\s*,?\\s*\\)`, "g");
	const bare = new RegExp(`^\\s*import\\s+${TARGET}`, "gm");
	const equals = new RegExp(`\\bimport\\s+\\w+\\s*=\\s*require\\s*\\(\\s*${TARGET}`, "g");
	for (const regex of [calls, bare, equals]) {
		for (const match of clean.matchAll(regex)) found.push({ target: match[1]!, typeOnly: false });
	}
	return found;
}

const importsOf = (file: string): Import[] =>
	importsIn(readFileSync(file, "utf8")).map((found) => ({ file, ...found }));

const sources = [...files(SRC), ...files(join(ROOT, "e2e"))];
const imports = sources.flatMap(importsOf);
const importing = (name: string) => imports.filter(({ target }) => target.endsWith(name));
const shown = (list: Import[]) => list.map(({ file }) => relative(ROOT, file));

test("the directory holds the two generated files and the tests, nothing else", () => {
	const names = readdirSync(join(SRC, "api"), { recursive: true }).map(String).toSorted();
	expect(names).toEqual(["client.gen.server.ts", "guard.test.ts", "schemas.gen.ts"]);
});

test("the generated client and the mutator are imported from `src/server/` only", () => {
	for (const name of ["client.gen.server.ts", "backend-fetch.server.ts"]) {
		// The generated client is the one file outside `src/server/` allowed to import the mutator.
		const outside = importing(name).filter(
			({ file }) => !inServer(file) && !isTest(file) && !file.endsWith("client.gen.server.ts"),
		);
		// Not even as a type: the build of the browser refuses the file by its name.
		expect(shown(outside), name).toEqual([]);
	}
});

test("the schemas are imported outside `src/server/` as types only", () => {
	const values = importing("schemas.gen.ts").filter(
		({ file, typeOnly }) => !inServer(file) && !isTest(file) && !typeOnly,
	);
	expect(shown(values)).toEqual([]);
});

test("the generated client has no absolute URL: the host comes from the mutator", () => {
	const client = withoutComments(readFileSync(join(SRC, "api", "client.gen.server.ts"), "utf8"));
	expect(client).not.toMatch(/https?:\/\//);
	expect(client).toMatch(/`\/api\//);
});

test("neither the generated client nor the mutator logs", () => {
	for (const file of [
		join(SRC, "api", "client.gen.server.ts"),
		join(SRC, "server", "backend-fetch.server.ts"),
	]) {
		expect(withoutComments(readFileSync(file, "utf8")), file).not.toMatch(/\bconsole\b/);
	}
});

test("the generated client only imports the mutator", () => {
	const targets = importsOf(join(SRC, "api", "client.gen.server.ts")).map(({ target }) => target);
	expect(targets).toEqual(["../server/backend-fetch.server.ts"]);
});

test("the import detection sees every form of import", () => {
	const target = "../api/client.gen.server.ts";
	const forms = [
		`import { a } from "${target}";`,
		`import { a } from '${target}';`,
		`import a from \`${target}\`;`,
		`import * as a from "${target}";`,
		`import {\n\ta,\n\tb,\n} from "${target}";`,
		`export * from "${target}";`,
		`export { a } from "${target}";`,
		`import "${target}";`,
		`const a = await import("${target}");`,
		`const a = await import(\n\t'${target}',\n);`,
		`const a = require("${target}");`,
		`import a = require("${target}");`,
		`import { a } from "#/api/client.gen.server.ts";`,
	];
	for (const form of forms) {
		const found = importsIn(form);
		expect(found.length, form).toBeGreaterThan(0);
		expect(found[0]!.target.endsWith("client.gen.server.ts"), form).toBe(true);
		expect(found[0]!.typeOnly, form).toBe(false);
	}
	expect(importsIn(`import type { A } from "${target}";`)[0]!.typeOnly).toBe(true);
	expect(importsIn(`// import { a } from "${target}";`)).toEqual([]);
});
