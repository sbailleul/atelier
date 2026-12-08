import { useI18n } from "../i18n/context.tsx";
import type { HealthStatus } from "../server/fetch-health.ts";

export function HealthPage({ status }: { status: HealthStatus }) {
	const { t } = useI18n();
	return (
		<main className="mx-auto max-w-2xl px-4 py-16">
			<title>atelier</title>
			<h1 className="text-3xl font-bold">atelier</h1>
			<p className="mt-4">{t.apiStatus(status)}</p>
		</main>
	);
}
