// The report script decides what becomes public: run it on trapped, fake results.
// This test is itself part of the published report, and Allure records the arguments of `expect`
// as step names: assert on labels and booleans, never on the trapped values.
import { spawnSync } from "node:child_process";
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

const frontend = fileURLToPath(new URL("..", import.meta.url));
// Built at run time: nothing here must look like a secret to a scanner.
const token = ["gh", "p_", "FAKE".repeat(9)].join("");
const analyticsHost = ["google", "tagmanager.com"].join("");

const repositories = [];
afterEach(() => {
	for (const path of repositories.splice(0)) rmSync(path, { recursive: true, force: true });
});

function write(path, content) {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

/** A throwaway repository holding a copy of the real script and of its configuration. */
function fakeRepository() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "allure-report-")));
	repositories.push(root);
	const front = join(root, "frontend");
	mkdirSync(join(front, "scripts"), { recursive: true });
	for (const file of ["scripts/allure-report.mjs", "allurerc.mjs"]) {
		copyFileSync(join(frontend, file), join(front, file));
	}
	return { root, front, report: join(front, "allure-report") };
}

const run = ({ front }) =>
	spawnSync(process.execPath, [join(front, "scripts/allure-report.mjs")], { encoding: "utf8" });

const readAll = (directory) =>
	readdirSync(directory, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"))
		.join("\n");

describe("allure-report", () => {
	it("publishes outcomes without attachments, logs, hosts, paths nor tokens", () => {
		const repository = fakeRepository();
		const results = join(repository.front, "allure-results");
		const traps = {
			"attachment name": "TRAP-ATTACHMENT-NAME",
			"attachment content": "TRAP-ATTACHMENT-CONTENT",
			"machine name": "TRAP-HOST",
			"thread name": "TRAP-THREAD",
			"repository path": `${repository.root}/`,
			"home directory": "/home/trap-person/",
			token,
			"captured log": "TRAP-LOG",
		};
		const message = `${token} in ${repository.root}/src/a.ts and /home/trap-person/b`;
		const attachments = [
			{ name: traps["attachment name"], source: "1-attachment.txt", type: "text/plain" },
		];
		for (const runner of ["vitest", "playwright"]) {
			write(join(results, runner, "1-attachment.txt"), traps["attachment content"]);
			write(
				join(results, runner, `${runner}-result.json`),
				JSON.stringify({
					uuid: runner,
					historyId: runner,
					name: `kept-${runner}`,
					status: "failed",
					statusDetails: { message, trace: message },
					stage: "finished",
					start: 1,
					stop: 2,
					attachments,
					steps: [{ name: message, status: "failed", attachments, steps: [] }],
					parameters: [{ name: "path", value: message }],
					labels: [
						{ name: "host", value: traps["machine name"] },
						{ name: "thread", value: traps["thread name"] },
					],
				}),
			);
			write(
				join(results, runner, `${runner}-container.json`),
				JSON.stringify({
					uuid: `${runner}-container`,
					children: [runner],
					befores: [{ name: message, status: "passed", attachments }],
				}),
			);
		}
		write(
			join(results, "rust", "junit.xml"),
			`<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="nextest-run" tests="1" failures="1" errors="0">
<testsuite name="backend" tests="1" failures="1" errors="0">
<testcase name="kept-rust" classname="backend" time="0.1">
<failure message="${message}" type="test failure">${message}</failure>
<system-out>${traps["captured log"]}</system-out>
<system-err>${traps["captured log"]}</system-err>
</testcase>
</testsuite>
</testsuites>`,
		);
		// A previous run, as downloaded from the site, followed by a truncated line.
		write(
			join(results, "history.jsonl"),
			`${JSON.stringify({ uuid: "old", testResults: {}, note: message })}\n{"uuid":`,
		);
		symlinkSync(join(frontend, "node_modules"), join(repository.front, "node_modules"));

		const { status, stderr } = run(repository);

		// Logs never reach the report, unlike assertion messages.
		if (status !== 0) console.error(stderr);
		expect(status).toBe(0);
		const published = readAll(repository.report);
		const kept = ["kept-rust", "kept-vitest", "kept-playwright"];
		expect(kept.filter((name) => !published.includes(name))).toEqual([]);
		const leaked = Object.keys(traps).filter((label) => published.includes(traps[label]));
		expect(leaked).toEqual([]);
		expect(published.includes(analyticsHost)).toBe(false);
	}, 60_000);

	it("keeps no report when an unexpected analytics tag survives", () => {
		const repository = fakeRepository();
		// Stands for a later Allure whose tag no longer has the shape the script removes.
		const html = `<script defer src="https://www.${analyticsHost}/gtag/js"></script>`;
		const allure = join(repository.front, "node_modules/.bin/allure");
		write(
			allure,
			`#!/bin/sh
mkdir -p allure-report
printf '%s' '${html}' > allure-report/index.html
printf '{}\\n' > allure-results/history.jsonl
`,
		);
		chmodSync(allure, 0o755);

		const { status, stderr } = run(repository);

		expect(status).toBe(1);
		expect(stderr.includes("index.html")).toBe(true);
		expect(existsSync(repository.report)).toBe(false);
	}, 60_000);
});
