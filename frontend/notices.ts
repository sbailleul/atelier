/**
 * Third-party notices of what is served under a copyleft licence (ADR 0007): `elkjs`. Written from
 * the installed package, so that the version and the licence are those of the served file.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import type { Plugin } from "vite";

const FILE = "third-party-notices.txt";

export function elkjsNotices(): string {
	const require = createRequire(import.meta.url);
	const root = dirname(require.resolve("elkjs/package.json"));
	const read = (file: string) => readFileSync(join(root, file), "utf8");
	const { version } = JSON.parse(read("package.json")) as { version: string };
	// The minified worker carries none: they are read from the readable file of the same package.
	const copyrights = [...new Set(read("lib/elk-api.js").match(/Copyright \(c\) [^\n]+/g))];
	if (copyrights.length === 0) throw new Error("No copyright notice found in elkjs");
	return [
		"THIRD-PARTY NOTICES",
		"",
		"This file holds the notices of elkjs only. It does not list all the third-party components",
		"that this application serves to your browser.",
		"",
		`elkjs ${version}`,
		"",
		"License: Eclipse Public License 2.0 (EPL-2.0). elkjs is offered under",
		'"EPL-2.0 OR GPL-3.0-or-later": it is distributed here under the EPL-2.0, not under the GPL.',
		"",
		"It is served unmodified, in its own file (elk-worker.min.js of the package).",
		"",
		...copyrights,
		"",
		'No warranty: the program is provided on an "AS IS" basis, without warranties or conditions',
		"of any kind, and its contributors accept no liability, as set out in sections 5 and 6 of the",
		"license below.",
		"",
		`Source code of elkjs ${version}, available under the EPL-2.0:`,
		`  https://github.com/kieler/elkjs/tree/${version}`,
		`Source code of the Eclipse Layout Kernel (ELK) ${version}, from which it is compiled:`,
		`  https://github.com/eclipse-elk/elk/tree/v${version}`,
		"",
		"=".repeat(80),
		"",
		read("LICENSE.md"),
	].join("\n");
}

/** Emits the file with the client build, and serves it in development. */
export function thirdPartyNotices(): Plugin {
	return {
		name: "third-party-notices",
		generateBundle() {
			if (this.environment.name !== "client") return;
			// With a byte order mark: the server may not name the encoding.
			this.emitFile({ type: "asset", fileName: FILE, source: `﻿${elkjsNotices()}` });
		},
		configureServer(server) {
			server.middlewares.use(`/${FILE}`, (_request, response) => {
				response.setHeader("content-type", "text/plain; charset=utf-8");
				response.end(elkjsNotices());
			});
		},
	};
}
