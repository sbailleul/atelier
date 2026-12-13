import { expect, test, vi } from "vitest";

import {
	lastAddress,
	parseClientIpHeader,
	visitorAddress,
	warnClientIpHeader,
} from "./client-address.ts";

const peer = "172.18.0.2";
const forged = "198.51.100.9";

function address(headerName: string | undefined, headers: Record<string, string>) {
	return visitorAddress({ peer, headerName, header: (name) => headers[name] });
}

test("without setting, the connection address, even with a forged header", () => {
	expect(address(undefined, {})).toBe(peer);
	expect(
		address(undefined, { "x-forwarded-for": forged, "x-real-ip": forged, "x-client-ip": forged }),
	).toBe(peer);
});

test("with setting, the configured header is read", () => {
	expect(address("x-forwarded-for", { "x-forwarded-for": "203.0.113.7" })).toBe("203.0.113.7");
	expect(address("x-real-ip", { "x-forwarded-for": forged, "x-real-ip": "203.0.113.7" })).toBe(
		"203.0.113.7",
	);
});

test("with setting but header absent or empty, the connection address", () => {
	expect(address("x-forwarded-for", {})).toBe(peer);
	expect(address("x-forwarded-for", { "x-forwarded-for": " " })).toBe(peer);
});

test("in a list, the last entry: the one our proxy appended, not the forged ones", () => {
	expect(address("x-forwarded-for", { "x-forwarded-for": `${forged}, 203.0.113.7` })).toBe(
		"203.0.113.7",
	);
	expect(lastAddress("a, b ,c")).toBe("c");
	expect(lastAddress("a,")).toBeUndefined();
	expect(lastAddress(undefined)).toBeUndefined();
});

test("the setting is a header name, case ignored, or nothing", () => {
	expect(parseClientIpHeader(" X-Forwarded-For ")).toBe("x-forwarded-for");
	for (const value of [undefined, "", "  ", "x forwarded", "a:b", "a\r\nb"]) {
		expect(parseClientIpHeader(value)).toBeUndefined();
	}
});

test("warns at startup only for a value that is not a header name", () => {
	const warn = vi.fn<(message: string) => void>();
	warnClientIpHeader(undefined, warn);
	warnClientIpHeader("X-Forwarded-For", warn);
	expect(warn).not.toHaveBeenCalled();
	warnClientIpHeader("not a name", warn);
	expect(warn).toHaveBeenCalledTimes(1);
});
