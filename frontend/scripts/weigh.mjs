// Minified and gzipped weight of each graph library, React excluded: `pnpm bench:weight`.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { build } from "vite";

const entries = {
	"@xyflow/react (ReactFlow, Handle, provider)":
		'export { ReactFlow, ReactFlowProvider, Handle, useReactFlow, MarkerType, Position } from "@xyflow/react";',
	"@dagrejs/dagre (graphlib, layout)": 'export { graphlib, layout } from "@dagrejs/dagre";',
};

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
	const bytes = Buffer.concat(output.filter((o) => o.code).map((o) => Buffer.from(o.code)));
	rows.push({
		library: name,
		"minified (kB)": +(bytes.length / 1000).toFixed(1),
		"gzip (kB)": +(gzipSync(bytes).length / 1000).toFixed(1),
	});
}
console.table(rows);
