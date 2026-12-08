// Builds the single Allure report from the Rust, Vitest and Playwright results.
// The report is published: only test outcomes go in, never attachments, logs, hosts or paths.
import { execFileSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const frontend = fileURLToPath(new URL("..", import.meta.url));
const repository = join(frontend, "..").replace(/\/$/, "");
const results = join(frontend, "allure-results");
const staging = join(results, "public");
const report = join(frontend, "allure-report");

const SECRET = /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g;
const HOME = /\/(?:home\/[^/\s"'<>]+|Users\/[^/\s"'<>]+|root)\//g;

const scrub = (text) =>
	text.replaceAll(`${repository}/`, "").replace(HOME, "~/").replace(SECRET, "[redacted]");

/** Drops attachments and the labels naming the machine, at any depth. */
function clean(value) {
	if (typeof value === "string") return scrub(value);
	if (Array.isArray(value)) return value.map(clean);
	if (value === null || typeof value !== "object") return value;
	const copy = {};
	for (const [key, child] of Object.entries(value)) {
		if (key === "attachments") copy[key] = [];
		else if (key === "labels") {
			copy[key] = clean(child.filter(({ name }) => name !== "host" && name !== "thread"));
		} else copy[key] = clean(child);
	}
	return copy;
}

/** Puts every suite under the name of its runner. */
function groupUnder(runner, result) {
	const names = ["parentSuite", "suite", "subSuite"];
	const labels = result.labels ?? [];
	const path = names.flatMap((name) => labels.filter((label) => label.name === name));
	const [first, ...rest] = path.map((label) => label.value);
	const grouped = [runner, first, rest.join(" › ")];
	result.labels = [
		...labels.filter((label) => !names.includes(label.name)),
		...names.flatMap((name, i) => (grouped[i] ? [{ name, value: grouped[i] }] : [])),
	];
	return result;
}

function isJson(line) {
	try {
		return Boolean(JSON.parse(line));
	} catch {
		return false;
	}
}

const list = (directory) => (existsSync(directory) ? readdirSync(directory) : []);
const save = (name, content) => writeFileSync(join(staging, name), content);

rmSync(staging, { recursive: true, force: true });
rmSync(report, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });

const found = { Rust: 0, Vitest: 0, Playwright: 0 };

for (const runner of ["Vitest", "Playwright"]) {
	const directory = join(results, runner.toLowerCase());
	// Only results and fixtures are read: attachment files (traces, screenshots, logs) stay behind.
	for (const name of list(directory)) {
		const isResult = name.endsWith("-result.json");
		if (!isResult && !name.endsWith("-container.json")) continue;
		const content = clean(JSON.parse(readFileSync(join(directory, name), "utf8")));
		save(name, JSON.stringify(isResult ? groupUnder(runner, content) : content));
		if (isResult) found[runner] += 1;
	}
}

const junit = join(results, "rust", "junit.xml");
if (existsSync(junit)) {
	const xml = readFileSync(junit, "utf8").replace(/<(system-(?:out|err))>[\s\S]*?<\/\1>/g, "");
	found.Rust = xml.match(/<testcase\b/g)?.length ?? 0;
	// Allure shows `&apos;` as is in failure messages.
	save("rust-junit.xml", scrub(xml.replaceAll("&apos;", "'")));
}

// A suite that could not run must not look like a green report.
for (const [runner, count] of Object.entries(found)) {
	if (count > 0) continue;
	console.warn(`No result for ${runner}: reported as broken.`);
	const now = Date.now();
	save(
		`missing-${runner.toLowerCase()}-result.json`,
		JSON.stringify({
			uuid: `missing-${runner.toLowerCase()}`,
			historyId: `missing-${runner.toLowerCase()}`,
			name: `${runner} : aucun résultat`,
			status: "broken",
			statusDetails: { message: "La suite n'a produit aucun résultat : voir le journal de la CI." },
			stage: "finished",
			start: now,
			stop: now,
			labels: [{ name: "parentSuite", value: runner }],
		}),
	);
}

// A damaged history (partial download) is dropped line by line instead of stopping the report.
const history = join(results, "history.jsonl");
if (existsSync(history)) {
	const runs = readFileSync(history, "utf8").split("\n").filter(isJson);
	writeFileSync(history, runs.map((run) => `${scrub(run)}\n`).join(""));
}

execFileSync(
	join(frontend, "node_modules", ".bin", "allure"),
	["generate", relative(frontend, staging), "--output", relative(frontend, report)],
	{ cwd: frontend, stdio: "inherit" },
);

// Allure 3.33.0 always adds Google Analytics to this report (ALLURE_NO_ANALYTICS is ignored).
const index = join(report, "index.html");
const ANALYTICS =
	/<script async src="https:\/\/www\.googletagmanager\.com\/[^"]*"><\/script>\s*<script>[\s\S]*?<\/script>/;
writeFileSync(index, readFileSync(index, "utf8").replace(ANALYTICS, ""));
copyFileSync(history, join(report, "history.jsonl"));

// Last guard on what was actually generated, application bundles excluded.
const leaks = [];
for (const entry of readdirSync(report, { recursive: true, withFileTypes: true })) {
	if (!entry.isFile() || /\.(?:js|css|woff2?|png|svg|ico)$/.test(entry.name)) continue;
	const file = join(entry.parentPath, entry.name);
	const text = readFileSync(file, "utf8");
	const hit = [`${repository}/`, "googletagmanager"].find((needle) => text.includes(needle));
	if (hit || text.match(HOME) || text.match(SECRET)) leaks.push(relative(report, file));
}
if (leaks.length > 0) {
	rmSync(report, { recursive: true, force: true });
	console.error(`Private data in the generated report, nothing kept:\n${leaks.join("\n")}`);
	process.exit(1);
}

console.log(`Report in frontend/allure-report (${JSON.stringify(found)}).`);
