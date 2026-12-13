import { Link } from "@tanstack/react-router";

import { repositoryUrl } from "../analysis/repository.ts";
import { useVisit } from "../analysis/visit.tsx";
import { useI18n } from "../i18n/context.tsx";
import { LINK, SECONDARY_BUTTON_LINK, Untranslated } from "./ui.tsx";

/**
 * Starts a new analysis of the repository of a snapshot. Same effect as sending the form: an
 * answer already received in the visit is forgotten, so the repository is read again. Nothing is
 * analyzed until the visitor activates it.
 */
export function AnalyzeNowLink({ repo }: { repo: string }) {
	const visit = useVisit();
	const { t } = useI18n();
	return (
		<Link
			to="/analyze"
			search={{ repo }}
			className={SECONDARY_BUTTON_LINK}
			onClick={(event) => {
				// Opening in another tab or window leaves this one as it is.
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				visit.sent(repositoryUrl(repo));
				visit.refresh(repo);
			}}
		>
			{t.analyzeNow}
		</Link>
	);
}

/**
 * `mailto:` whose text holds the address, so that it can be copied without a mail client. The
 * subject is filled in; the body holds the address of the snapshot, which says which one to remove.
 */
export function RemovalContact({ email, address }: { email: string; address: string }) {
	const { t } = useI18n();
	const query = new URLSearchParams({ subject: t.removalSubject, body: address });
	// `+` stands for a space in a form, not in a `mailto:`.
	const href = `mailto:${email}?${query.toString().replaceAll("+", "%20")}`;
	return (
		<p className="wrap-anywhere">
			<a href={href} className={LINK}>
				<Untranslated sentence={t.removalContact} name={email} />
			</a>
		</p>
	);
}
