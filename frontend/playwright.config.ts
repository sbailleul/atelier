/// <reference types="node" />
import { defineConfig, devices } from "@playwright/test";

const PRODUCTION = "http://localhost:4173";
const PROXIED = "http://localhost:4174";
const DEVELOPMENT = "http://localhost:5199";
const CI = Boolean(process.env.CI);
// `e2e/fake-backend.ts` stands in for the back.
const BACKEND = "http://127.0.0.1:4599";

export default defineConfig({
	testDir: "e2e",
	forbidOnly: CI,
	retries: CI ? 1 : 0,
	workers: 2,
	reporter: [["list"], ["allure-playwright", { resultsDir: "allure-results/playwright" }]],
	use: { ...devices["Desktop Chrome"], trace: "retain-on-failure" },
	projects: [
		// Behaviour, on the production build.
		{ name: "chromium", testMatch: "*.e2e.ts", use: { baseURL: PRODUCTION } },
		// Same build, with `CLIENT_IP_HEADER` set: the front behind a proxy.
		{ name: "proxied", testMatch: "*.proxied.ts", use: { baseURL: PROXIED } },
		// React warnings only exist in development.
		{ name: "dev", testMatch: "*.dev.ts", use: { baseURL: DEVELOPMENT } },
		// Timings, run on demand (`pnpm perf`): too machine dependent for CI.
		{ name: "perf", testMatch: "*.perf.ts", use: { baseURL: PRODUCTION } },
	],
	webServer: [
		{
			command: "node e2e/fake-backend.ts",
			url: `${BACKEND}/api/health`,
			reuseExistingServer: !CI,
		},
		{
			command: "pnpm build && pnpm preview --port 4173 --strictPort",
			url: PRODUCTION,
			// A made up address: the page of a snapshot shows it. The development server has none.
			env: { BACKEND_URL: BACKEND, SNAPSHOT_CONTACT_EMAIL: "removal@example.test" },
			reuseExistingServer: !CI,
			timeout: 120_000,
		},
		{
			// Waits for the build of the server above, which it reuses.
			command: `sh -c "until curl -fs ${PRODUCTION} >/dev/null; do sleep 1; done; pnpm preview --port 4174 --strictPort --bypass-lock"`,
			url: PROXIED,
			env: { BACKEND_URL: BACKEND, CLIENT_IP_HEADER: "X-Real-IP" },
			reuseExistingServer: !CI,
			timeout: 180_000,
		},
		{
			command: "pnpm exec vite dev --port 5199 --strictPort",
			url: DEVELOPMENT,
			env: { BACKEND_URL: BACKEND },
			reuseExistingServer: !CI,
			timeout: 120_000,
		},
	],
});
