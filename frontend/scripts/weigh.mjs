// Minified and gzipped weight of each graph library, React excluded: `pnpm bench:weight`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { build } from "vite";

const entries = {
	"@xyflow/react (ReactFlow, Handle, provider)":
		'export { ReactFlow, ReactFlowProvider, Handle, useReactFlow, MarkerType, Position } from "@xyflow/react";',
};

const row = (library, bytes) => ({
	library,
	"minified (kB)": +(bytes.length / 1000).toFixed(1),
	"gzip (kB)": +(gzipSync(bytes).length / 1000).toFixed(1),
});

// Entry files live under node_modules so that the libraries resolve from there.
const directory = resolve("node_modules/.weigh");
mkdirSync(directory, { recursive: true });

const rows = [];
for (const [name, code] of Object.entries(entries)) {
	const entry = resolve(directory, "entry.js");
	writeFileSync(entry, code);
	const result = await build({
		configFile: false,
		logLevel: "silent",
		define: { "process.env.NODE_ENV": '"production"' },
		build: {
			write: false,
			// Not the library mode, which keeps whitespace in ES output.
			rolldownOptions: {
				input: entry,
				preserveEntrySignatures: "strict",
				external: [/^react($|\/)/, /^react-dom($|\/)/],
			},
			minify: true,
		},
	});
	const output = [result].flat().flatMap((r) => r.output);
	rows.push(row(name, Buffer.concat(output.filter((o) => o.code).map((o) => Buffer.from(o.code)))));
}
// The layout engine is served as published, never rebuilt (EPL-2.0).
rows.push(
	row("elkjs (elk-worker.min.js)", readFileSync("node_modules/elkjs/lib/elk-worker.min.js")),
);
console.table(rows);
