import { defineConfig } from "allure";

export default defineConfig({
	name: "atelier : tests",
	// Only the JUnit results of Rust come without a parent suite.
	defaultLabels: { parentSuite: "Rust" },
	// One line per run, published with the report and read back by the next run on main.
	historyPath: "allure-results/history.jsonl",
	historyLimit: 20,
	plugins: {
		awesome: { options: { reportLanguage: "fr", groupBy: ["parentSuite", "suite", "subSuite"] } },
	},
});
