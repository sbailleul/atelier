import { createServerFn } from "@tanstack/react-start";
import { getCookie, getRequestHeader, setCookie } from "@tanstack/react-start/server";

import { isLocale, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, negotiateLocale } from "../i18n/locale.ts";

export const getLocale = createServerFn({ method: "GET" }).handler(() =>
	negotiateLocale(getCookie(LOCALE_COOKIE), getRequestHeader("accept-language")),
);

/**
 * Set by the server rather than by `document.cookie`, which Safari expires after 7 days.
 * Cross-site calls are rejected by the CSRF middleware that Start installs by default.
 */
export const saveLocale = createServerFn({ method: "POST" })
	.validator((data: unknown) => {
		if (!isLocale(data)) throw new Error("Unsupported locale");
		return data;
	})
	.handler(({ data }) => {
		setCookie(LOCALE_COOKIE, data, {
			path: "/",
			sameSite: "lax",
			secure: import.meta.env.PROD,
			maxAge: LOCALE_COOKIE_MAX_AGE,
		});
	});
