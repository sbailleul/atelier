import { saveLocale } from "../server/locale.ts";
import type { Locale } from "./locale.ts";

let queue: Promise<unknown> = Promise.resolve();

/** Calls are chained so that the last choice is also the last cookie written. */
export function rememberLocale(locale: Locale) {
	// If saving fails, the choice still applies to this visit.
	queue = queue.then(() => saveLocale({ data: locale })).catch(() => {});
}
