// Production entry point (ADR 0011). It starts srvx through its API instead of its CLI,
// because the CLI always installs a logger that writes every request URL, `/s/<id>` included
// (ADR 0009: no snapshot address in the logs). Nothing is logged per request here.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { serve } from "srvx";
import { staticMiddleware } from "srvx/static";

const dist = resolve(process.env.DIST_DIR ?? "dist");
const clientDir = resolve(dist, "client");
const serverEntry = resolve(dist, "server/server.js");

// Importing the build runs src/server.ts, hence its start-up warnings.
const { default: app } = await import(pathToFileURL(serverEntry).href);

const server = serve({
	port: Number(process.env.PORT ?? 3000),
	hostname: process.env.HOST ?? "0.0.0.0",
	gracefulShutdown: true,
	// No request detail in the log: only the fact of the failure.
	error: (error) => {
		console.error(`request failed: ${error instanceof Error ? error.name : "unknown error"}`);
		return new Response("Internal Server Error", { status: 500 });
	},
	fetch: (request) => app.fetch(request),
	middleware: existsSync(clientDir) ? [staticMiddleware({ dir: clientDir })] : [],
});
await server.ready();
console.log(`listening on ${server.url}`);
