import { Link } from "@tanstack/react-router";

import { useVisit } from "../analysis/visit.tsx";
import { useI18n } from "../i18n/context.tsx";

/**
 * Leads to an empty field. The visit forgets the last address instead of marking the history
 * entry: what is sent from that field must prefill it again when the visitor comes back.
 */
export function AnotherRepositoryLink({ className }: { className: string }) {
	const visit = useVisit();
	const { t } = useI18n();
	return (
		<Link
			to="/"
			className={className}
			onClick={(event) => {
				// Opening in another tab or window leaves this one as it is.
				if (!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) visit.sent("");
			}}
		>
			{t.analyzeAnother}
		</Link>
	);
}
