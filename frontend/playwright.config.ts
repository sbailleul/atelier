/// <reference types="node" />
import { defineConfig, devices } from "@playwright/test";

const PRODUCTION = "http://localhost:4173";
const DEVELOPMENT = "http://localhost:5199";
const CI = Boolean(process.env.CI);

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
		// React warnings only exist in development.
		{ name: "dev", testMatch: "*.dev.ts", use: { baseURL: DEVELOPMENT } },
		// Timings, run on demand (`pnpm perf`): too machine dependent for CI.
		{ name: "perf", testMatch: "*.perf.ts", use: { baseURL: PRODUCTION } },
	],
	webServer: [
		{
			command: "pnpm build && pnpm preview --port 4173 --strictPort",
			url: `${PRODUCTION}/lab/graph`,
			reuseExistingServer: !CI,
			timeout: 120_000,
		},
		{
			command: "pnpm exec vite dev --port 5199 --strictPort",
			url: `${DEVELOPMENT}/lab/graph`,
			reuseExistingServer: !CI,
			timeout: 120_000,
		},
	],
});
