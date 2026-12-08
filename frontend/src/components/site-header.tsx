import { useI18n } from "../i18n/context.tsx";
import { LOCALE_NAMES, LOCALES } from "../i18n/locale.ts";

export function SiteHeader() {
	const { locale, t, chosen, choose } = useI18n();
	return (
		<header className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-x-4 px-4 py-2">
			<span translate="no" className="font-semibold">
				atelier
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
						className="min-h-11 rounded-lg px-2 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 aria-[current=true]:font-bold aria-[current=true]:underline"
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
