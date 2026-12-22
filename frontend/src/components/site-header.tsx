import { useI18n } from "../i18n/context.tsx";
import { LOCALE_NAMES, LOCALES } from "../i18n/locale.ts";
import { CONTAINER } from "./ui.tsx";

/** The mark is decorative: the word "chara" is visible beside it. */
const DECORATIVE = "";

export function SiteHeader() {
	const { locale, t, chosen, choose } = useI18n();
	return (
		<header className={`${CONTAINER} flex flex-wrap items-center justify-between gap-x-4 py-2`}>
			<span translate="no" className="flex items-center gap-2 font-semibold">
				<picture>
					<source srcSet="/mark-light.svg" media="(prefers-color-scheme: light)" />
					<img src="/mark-dark.svg" alt={DECORATIVE} width={28} height={28} />
				</picture>
				chara
			</span>
			<div role="group" aria-label={t.languageGroup} className="ml-auto flex gap-1">
				{LOCALES.map((option) => (
					<button
						key={option}
						type="button"
						lang={option}
						translate="no"
						aria-current={option === locale ? "true" : undefined}
						onClick={() => choose(option)}
						className="min-h-11 rounded-lg px-2 underline-offset-4 aria-[current=true]:font-bold aria-[current=true]:underline"
					>
						{LOCALE_NAMES[option]}
					</button>
				))}
			</div>
			{/* Present from the first render, so that screen readers pick up the change. */}
			<p role="status" className="sr-only">
				{chosen ? t.languageAnnouncement : null}
			</p>
		</header>
	);
}
