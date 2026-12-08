/** Made up answers of the back, for the unit and end-to-end tests. */
import type { Analysis } from "./contract.ts";

export function analysisOf(name: string, overrides: Partial<Analysis> = {}): Analysis {
	return {
		schemaVersion: 1,
		source: {
			name,
			branch: "main",
			revision: "0123456789abcdef0123456789abcdef01234567",
			url: `https://github.com/${name}`,
		},
		generatedAt: "2026-12-05T14:05:00Z",
		truncated: false,
		truncationCauses: [],
		summary: {
			workflows: 1,
			dependencies: 1,
			missing: 0,
			omitted: { entrypoints: 0, dependencies: 0, edges: 0 },
		},
		nodes: [
			{ id: "a", kind: "workflow", name: "ci.yml", entrypoint: true, status: "analyzed" },
			{
				id: "b",
				kind: "action",
				name: "actions/checkout",
				version: { requested: "v5" },
				entrypoint: false,
				status: "analyzed",
			},
		],
		edges: [{ id: "e", from: "a", to: "b", kind: "uses", assumed: false }],
		...overrides,
	};
}
