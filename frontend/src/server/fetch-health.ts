export async function fetchHealth(baseUrl: string): Promise<string> {
	try {
		const response = await fetch(`${baseUrl}/api/health`, {
			signal: AbortSignal.timeout(2000),
		});
		if (!response.ok) return "indisponible";
		const body = (await response.json()) as { status: string };
		return body.status;
	} catch {
		return "indisponible";
	}
}
