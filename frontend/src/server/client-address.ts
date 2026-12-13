/**
 * Address of the visitor, as seen by the front server (ADR 0005, 0011). Pure: the request is read
 * by `visitor-address.ts`.
 *
 * Without setting, the address is the one of the TCP connection and no header is read, whatever
 * the request carries. With `CLIENT_IP_HEADER` set to the name of a header, the address is read
 * from it: only to be set when every request goes through a reverse proxy that overwrites that
 * header and when nobody can reach the front around it. Production, behind Caddy (ADR 0011):
 * `X-Real-IP`, a single value that Caddy sets to the address of the connection.
 */

/** An HTTP header name (RFC 9110 token): anything else is a typing error, not a setting. */
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

export function parseClientIpHeader(value: string | undefined): string | undefined {
	const name = value?.trim();
	return name && HEADER_NAME.test(name) ? name.toLowerCase() : undefined;
}

/** Read at each request, as the runtime may inject the environment late. */
export const clientIpHeaderName = () => parseClientIpHeader(process.env.CLIENT_IP_HEADER);

/**
 * The last entry of the value, as a tolerance for a list: a proxy appends the address it saw at the
 * end, whereas the entries before it come from the visitor and can be forged. Right with one proxy
 * only: behind a CDN in front of Caddy, it is the address of the CDN.
 */
export function lastAddress(value: string | undefined): string | undefined {
	const last = value?.split(",").at(-1)?.trim();
	return last || undefined;
}

type Options = {
	/** Address of the connection received by the front server. */
	peer: string | undefined;
	/** Parsed name of the setting; `undefined`: not configured. */
	headerName: string | undefined;
	header: (name: string) => string | undefined;
};

/**
 * Without setting: `peer`. With one: the last entry of the configured header; absent or empty, back
 * to `peer`. Validation of the result as an address is left to `clientIpHeader`, which drops
 * anything unreadable.
 */
export function visitorAddress({ peer, headerName, header }: Options): string | undefined {
	if (!headerName) return peer;
	return lastAddress(header(headerName)) ?? peer;
}

/** At startup: a value that is not a header name is ignored, so the connection address is used. */
export function warnClientIpHeader(
	value = process.env.CLIENT_IP_HEADER,
	warn: (message: string) => void = (message) => console.warn(message),
) {
	if (value?.trim() && !parseClientIpHeader(value)) {
		warn("CLIENT_IP_HEADER is not a valid header name: the address of the connection is used.");
	}
}
