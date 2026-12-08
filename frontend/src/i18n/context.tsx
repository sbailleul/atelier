import { createContext, type ReactNode, use, useState } from "react";

import { en, type Messages } from "./en.ts";
import { fr } from "./fr.ts";
import type { Locale } from "./locale.ts";

const messages: Record<Locale, Messages> = { en, fr };

type I18n = {
	locale: Locale;
	t: Messages;
	/** True once the visitor picked a language in this visit. */
	chosen: boolean;
	choose: (locale: Locale) => void;
};

const I18nContext = createContext<I18n | null>(null);

type I18nProviderProps = {
	/** Decided by the server: the browser never detects on its own, so hydration matches. */
	detected: Locale;
	/** Remembers a manual choice for the next visits. */
	onChoose?: (locale: Locale) => void;
	children: ReactNode;
};

export function I18nProvider({ detected, onChoose, children }: I18nProviderProps) {
	const [choice, setChoice] = useState<Locale>();
	const locale = choice ?? detected;
	const choose = (next: Locale) => {
		setChoice(next);
		onChoose?.(next);
	};
	return (
		<I18nContext value={{ locale, t: messages[locale], chosen: choice !== undefined, choose }}>
			{children}
		</I18nContext>
	);
}

export function useI18n(): I18n {
	const i18n = use(I18nContext);
	if (!i18n) throw new Error("useI18n needs an I18nProvider");
	return i18n;
}
