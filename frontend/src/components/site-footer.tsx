import { useI18n } from "../i18n/context.tsx";
import { CONTAINER, LINK } from "./ui.tsx";

/** Written by the build (`notices.ts`), in English only. */
export const NOTICES_PATH = "/third-party-notices.txt";

/** On every screen: the licence of `elkjs` asks that its notices be reachable (ADR 0007). */
export function SiteFooter() {
	const { t } = useI18n();
	return (
		<footer className={`${CONTAINER} py-4 text-sm`}>
			{/* A new tab, so that a result is not lost. */}
			<a href={NOTICES_PATH} target="_blank" rel="noopener" hrefLang="en" className={LINK}>
				{t.thirdPartyNotices}
			</a>
		</footer>
	);
}
