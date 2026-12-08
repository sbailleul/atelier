/** Locale choice of ADR 0008: manual choice (cookie), then `Accept-Language`, then English. */
export const LOCALES = ["en", "fr"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "lang";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Each language is named in itself, whatever the interface language: not a translation. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", fr: "Français" };

/** Browsers send far less; the header is untrusted input. */
const MAX_HEADER_LENGTH = 1000;
const QUALITY = /^q=(0(\.\d{0,3})?|1(\.0{0,3})?)$/i;

export function isLocale(value: unknown): value is Locale {
	return LOCALES.some((locale) => locale === value);
}

function quality(parameter: string | undefined): number {
	if (parameter === undefined) return 1;
	const match = QUALITY.exec(parameter.trim());
	return match ? Number(match[1]) : 0;
}

/** First supported primary subtag, by decreasing `q`; header order breaks ties. */
function fromAcceptLanguage(header: string): Locale | undefined {
	if (header.length > MAX_HEADER_LENGTH) return undefined;
	return header
		.split(",")
		.map((range) => {
			const [tag = "", parameter] = range.split(";");
			const primary = tag.trim().toLowerCase().split("-")[0];
			return { primary, q: quality(parameter) };
		})
		.filter(({ q }) => q > 0)
		.toSorted((a, b) => b.q - a.q)
		.map(({ primary }) => primary)
		.find(isLocale);
}

export function negotiateLocale(
	cookie: string | undefined,
	acceptLanguage: string | undefined,
): Locale {
	if (isLocale(cookie)) return cookie;
	return fromAcceptLanguage(acceptLanguage ?? "") ?? DEFAULT_LOCALE;
}
