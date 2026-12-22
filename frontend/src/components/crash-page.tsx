import { Link } from "@tanstack/react-router";

import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";
import { Sky } from "./sky.tsx";
import { BUTTON, Heading, LINK, Screen } from "./ui.tsx";

/** Error screen of the router. The error itself is never shown: its text is not ours. */
export function CrashPage() {
	const { t } = useI18n();
	return (
		<Screen>
			<title>{documentTitle(t.crashTitle)}</title>
			<Sky />
			<Heading>{t.crashTitle}</Heading>
			<button type="button" onClick={() => window.location.reload()} className={BUTTON}>
				{t.reloadPage}
			</button>
			<p>
				<Link to="/" className={LINK}>
					{t.notFoundHome}
				</Link>
			</p>
		</Screen>
	);
}
