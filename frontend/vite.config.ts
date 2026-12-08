/// <reference types="node" />
/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { thirdPartyNotices } from "./notices.ts";

const config = defineConfig({
	resolve: { tsconfigPaths: true },
	plugins: [tailwindcss(), tanstackStart(), viteReact(), thirdPartyNotices()],
	test: {
		setupFiles: ["allure-vitest/setup"],
		reporters: [
			"default",
			// Vitest drops its GitHub annotations once reporters are listed.
			...(process.env.GITHUB_ACTIONS ? ["github-actions"] : []),
			["allure-vitest/reporter", { resultsDir: "allure-results/vitest" }],
		],
	},
});

export default config;
