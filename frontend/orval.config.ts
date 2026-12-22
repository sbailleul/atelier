import { defineConfig } from "orval";

/**
 * Zod schemas and server-side `fetch` client of the front, generated from the contract of the back
 * (ADR 0012). `pnpm api:types` writes them, `pnpm api:check` fails when they are stale.
 * Nothing here is strict: a field added by the back must not break a front deployed before it.
 */
export default defineConfig({
	zod: {
		input: "../docs/api/openapi.yaml",
		output: {
			client: "zod",
			mode: "single",
			target: "src/api/schemas.gen.ts",
			// Only the files of the other project and the tests are kept: the rest is generated.
			clean: ["!client.gen.server.ts", "!**/*.test.ts"],
			override: {
				zod: {
					version: 4,
					generateReusableSchemas: true,
					generateCompanionTypes: true,
					generate: { param: true, query: false, header: false, body: true, response: true },
				},
			},
		},
	},
	client: {
		input: "../docs/api/openapi.yaml",
		output: {
			client: "fetch",
			mode: "single",
			// `.server.` keeps the file out of the browser build (import protection of TanStack Start).
			target: "src/api/client.gen.server.ts",
			clean: ["!schemas.gen.ts", "!**/*.test.ts"],
			override: {
				enumGenerationType: "union",
				mutator: { path: "src/server/backend-fetch.server.ts", name: "backendFetch" },
			},
		},
	},
});
