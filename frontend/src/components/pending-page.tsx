import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";
import { Sky } from "./sky.tsx";
import { Heading, Screen, SECONDARY_BUTTON } from "./ui.tsx";

/** Also what the server renders: the analysis is only asked by the browser. */
export function PendingPage({ repo, onCancel }: { repo: string; onCancel: () => void }) {
	const { t } = useI18n();
	return (
		<Screen>
			<title>{documentTitle(t.pendingDocumentTitle(repo))}</title>
			<Sky twinkle />
			<Heading>{t.pendingTitle}</Heading>
			<p translate="no" className="font-semibold wrap-anywhere">
				{repo}
			</p>
			<p>{t.pendingMessage}</p>
			<noscript>
				<p>{t.noScript}</p>
			</noscript>
			{/* Indeterminate and decorative: no made up percentage. */}
			<div aria-hidden="true" className="space-y-3">
				<div className="h-2 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
				<div className="h-16 rounded-lg bg-muted" />
				<div className="h-16 rounded-lg bg-muted" />
			</div>
			<button type="button" onClick={onCancel} className={SECONDARY_BUTTON}>
				{t.cancel}
			</button>
		</Screen>
	);
}
