/** A code, not a text: the wording belongs to the dictionaries. */
export type HealthStatus = "ok" | "unavailable";

export async function fetchHealth(baseUrl: string): Promise<HealthStatus> {
	try {
		const response = await fetch(`${baseUrl}/api/health`, {
			signal: AbortSignal.timeout(2000),
		});
		if (!response.ok) return "unavailable";
		const body = (await response.json()) as { status?: unknown };
		return body.status === "ok" ? "ok" : "unavailable";
	} catch {
		return "unavailable";
	}
}
