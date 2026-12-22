import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";
import { Sky } from "./sky.tsx";
import { Heading, Screen } from "./ui.tsx";

/** Also what the server renders: the snapshot is only asked by the browser. No way to cancel. */
export function SnapshotPendingPage() {
	const { t } = useI18n();
	return (
		<Screen>
			<title>{documentTitle(t.snapshotLoadingTitle)}</title>
			<Sky twinkle />
			<Heading>{t.snapshotLoadingTitle}</Heading>
			<p>{t.snapshotLoadingMessage}</p>
			<noscript>
				<p>{t.snapshotNoScript}</p>
			</noscript>
			{/* Indeterminate and decorative: no made up percentage. */}
			<div aria-hidden="true" className="space-y-3">
				<div className="h-2 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
				<div className="h-16 rounded-lg bg-muted" />
				<div className="h-16 rounded-lg bg-muted" />
			</div>
		</Screen>
	);
}
