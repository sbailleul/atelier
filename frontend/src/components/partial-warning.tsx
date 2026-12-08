import type { Analysis } from "../analysis/contract.ts";
import { useI18n } from "../i18n/context.tsx";
import type { Messages } from "../i18n/en.ts";
import { formatResumeTime } from "../i18n/format.ts";
import type { Locale } from "../i18n/locale.ts";
import { Alert } from "./ui.tsx";

/**
 * The applicable sentences, in the order of the hand-off. The cause of a cut comes from
 * `truncationCauses` only, never from `issues`.
 */
export function partialSentences(t: Messages, locale: Locale, analysis: Analysis): string[] {
	const { truncated, truncationCauses, quotaResetAt, generatedAt, summary } = analysis;
	const { missing } = summary;
	const quota = truncationCauses.includes("quota_exhausted");
	const sentences: string[] = [];
	if (quota) sentences.push(t.quotaReached);
	if (truncationCauses.some((cause) => cause !== "quota_exhausted")) {
		sentences.push(t.limitReached);
	}
	if (missing > 0) {
		sentences.push(truncated ? t.notAnalyzedAndMore(missing) : t.couldNotAnalyze(missing));
	} else if (truncated) {
		sentences.push(t.referencesMayBeMissing);
	}
	if (quota && quotaResetAt !== undefined) {
		const time = formatResumeTime(locale, Date.parse(generatedAt), Date.parse(quotaResetAt));
		sentences.push(t.newAnalysisAfter(time));
	}
	return sentences;
}

/** Holds a time: only rendered in the browser. */
export function PartialWarning({ analysis }: { analysis: Analysis }) {
	const { locale, t } = useI18n();
	return (
		<Alert tone="warning" title={t.partialTitle}>
			{partialSentences(t, locale, analysis).map((sentence) => (
				<p key={sentence}>{sentence}</p>
			))}
		</Alert>
	);
}
