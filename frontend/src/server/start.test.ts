import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, expect, test } from "vitest";

// ADR 0009: the address of a snapshot (`/s/<id>`) never reaches the logs.
const secret = "s3cr3t-snapshot-id";
const dist = mkdtempSync(join(tmpdir(), "start-"));
afterAll(() => rmSync(dist, { recursive: true, force: true }));

test("the production entry serves pages and files without logging a request", async () => {
	mkdirSync(join(dist, "client"), { recursive: true });
	mkdirSync(join(dist, "server"), { recursive: true });
	writeFileSync(join(dist, "client/file.txt"), "static");
	writeFileSync(
		join(dist, "server/server.js"),
		`console.warn("start-up warning");
		export default { fetch: (request) => new Response("page " + new URL(request.url).pathname) };`,
	);
	const port = 30000 + Math.floor(Math.random() * 20000);
	const child = spawn(process.execPath, ["server.mjs"], {
		env: { ...process.env, DIST_DIR: dist, PORT: String(port), HOST: "127.0.0.1" },
	});
	let output = "";
	child.stdout.on("data", (chunk) => (output += chunk));
	child.stderr.on("data", (chunk) => (output += chunk));
	try {
		await expect.poll(() => output, { timeout: 15000 }).toContain("listening on");
		const base = `http://127.0.0.1:${port}`;
		expect(await (await fetch(`${base}/s/${secret}`)).text()).toBe(`page /s/${secret}`);
		expect(await (await fetch(`${base}/file.txt`)).text()).toBe("static");
		expect(output).toContain("start-up warning");
		expect(output).not.toContain(secret);
		expect(output).not.toContain("/file.txt");
	} finally {
		child.kill();
	}
});
