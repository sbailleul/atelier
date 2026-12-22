import { Link } from "@tanstack/react-router";

import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";
import { Sky } from "./sky.tsx";
import { Heading, LINK, Screen } from "./ui.tsx";

export function NotFoundPage() {
	const { t } = useI18n();
	return (
		<Screen>
			<title>{documentTitle(t.notFoundTitle)}</title>
			<Sky />
			<Heading>{t.notFoundTitle}</Heading>
			<p>
				<Link to="/" className={LINK}>
					{t.notFoundHome}
				</Link>
			</p>
		</Screen>
	);
}
