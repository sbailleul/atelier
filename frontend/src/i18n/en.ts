import type { HealthStatus } from "../server/fetch-health.ts";

const healthStatus: Record<HealthStatus, string> = { ok: "ok", unavailable: "unavailable" };

/** Reference dictionary (American English): its type is what every other one must satisfy. */
export const en = {
	languageGroup: "Language",
	languageAnnouncement: "Language: English.",
	apiStatus: (status: HealthStatus) => `API: ${healthStatus[status]}`,
	notFoundTitle: "Page not found",
	notFoundHome: "Back to home",
};

export type Messages = typeof en;
