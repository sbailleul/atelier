/** Numbers, dates and plurals of the interface language (ADR 0008), through `Intl` only. */
import type { Locale } from "./locale.ts";

export const INTL_TAGS: Record<Locale, string> = { en: "en-US", fr: "fr-FR" };

type Forms = { one: (n: string) => string; other: (n: string) => string };

export function pluralFor(locale: Locale) {
	const rules = new Intl.PluralRules(INTL_TAGS[locale]);
	const numbers = new Intl.NumberFormat(INTL_TAGS[locale]);
	return {
		number: (value: number) => numbers.format(value),
		/** Any category but `one` takes `other`. */
		plural: (count: number, forms: Forms) =>
			forms[rules.select(count) === "one" ? "one" : "other"](numbers.format(count)),
	};
}

/** Date and time in the time zone of the visitor: never call these during server rendering. */
export const formatDate = (locale: Locale, date: Date) =>
	new Intl.DateTimeFormat(INTL_TAGS[locale], { dateStyle: "medium" }).format(date);

export const formatTime = (locale: Locale, date: Date) =>
	new Intl.DateTimeFormat(INTL_TAGS[locale], { timeStyle: "short" }).format(date);

/** When to try again: rounded up to the minute, with the date if it falls on another day. */
export function formatRetryTime(locale: Locale, receivedAt: number, retryAfter: number) {
	const at = new Date(Math.ceil((receivedAt + retryAfter * 1000) / 60_000) * 60_000);
	const sameDay = at.toDateString() === new Date(receivedAt).toDateString();
	return new Intl.DateTimeFormat(INTL_TAGS[locale], {
		dateStyle: sameDay ? undefined : "medium",
		timeStyle: "short",
	}).format(at);
}
