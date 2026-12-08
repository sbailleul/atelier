import type { HealthStatus } from "../server/fetch-health.ts";
import type { Messages } from "./en.ts";

const healthStatus: Record<HealthStatus, string> = { ok: "ok", unavailable: "indisponible" };

export const fr: Messages = {
	languageGroup: "Langue",
	languageAnnouncement: "Langue : français.",
	apiStatus: (status) => `API : ${healthStatus[status]}`,
	notFoundTitle: "Page introuvable",
	notFoundHome: "Retour à l'accueil",
};
