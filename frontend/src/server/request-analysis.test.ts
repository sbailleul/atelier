import { afterEach, expect, test, vi } from "vitest";

import { analysisOf } from "../analysis/fixtures.ts";
import { BACKEND_TIMEOUT_MS, clientIpHeader, requestAnalysis } from "./request-analysis.ts";

afterEach(() => vi.unstubAllGlobals());

const options = { baseUrl: "http://api", repo: "o/r", peer: "203.0.113.7" };

function answer(response: () => Response) {
	const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
		Promise.resolve(response()),
	);
	vi.stubGlobal("fetch", fetch);
	return fetch;
}

const problem = (status: number, body: object, headers: Record<string, string> = {}) =>
	Response.json(body, { status, headers });

test("posts the repository with the address of the connection, and nothing else", async () => {
	const fetch = answer(() => Response.json(analysisOf("o/r")));
	expect(await requestAnalysis(options)).toEqual({ ok: true, analysis: analysisOf("o/r") });
	expect(fetch).toHaveBeenCalledTimes(1);
	const [url, init] = fetch.mock.calls[0]!;
	expect(url).toBe("http://api/api/analyses");
	expect(init.method).toBe("POST");
	expect(init.body).toBe('{"repositoryUrl":"https://github.com/o/r"}');
	expect(init.headers).toEqual({
		"Content-Type": "application/json",
		"X-Client-IP": "203.0.113.7",
	});
});

test.each([
	["203.0.113.7", "203.0.113.7"],
	["2001:db8::1", "2001:db8::1"],
	["::ffff:203.0.113.7", "::ffff:203.0.113.7"],
	["fe80::1%eth0", "fe80::1"],
])("sends %s as %s", (peer, sent) => {
	expect(clientIpHeader(peer)).toEqual({ "X-Client-IP": sent });
});

test.each([undefined, "", "unknown", "203.0.113.7, 10.0.0.1", "203.0.113.7:443"])(
	"sends no address for %j",
	(peer) => {
		expect(clientIpHeader(peer)).toEqual({});
	},
);

test("relays status, code and retryAfter, never a text of the API", async () => {
	const body = { title: "Too many", status: 429, code: "rate_limited" };
	answer(() => problem(429, body, { "Retry-After": "360" }));
	const result = await requestAnalysis(options);
	expect(result).toStrictEqual({
		ok: false,
		failure: { status: 429, code: "rate_limited", retryAfter: 360 },
	});
	expect(JSON.stringify(result)).not.toMatch(/Too many/);
});

test("relays a code it does not know, as it is", async () => {
	answer(() => problem(500, { title: "x", status: 500, code: "brand_new_code" }));
	expect(await requestAnalysis(options)).toMatchObject({
		ok: false,
		failure: { status: 500, code: "brand_new_code" },
	});
});

test.each(["0", "soon", "-1", "1.5", "Wed, 21 Oct 2026 07:28:00 GMT"])(
	"ignores a Retry-After of %j",
	async (value) => {
		answer(() => problem(503, { code: "busy" }, { "Retry-After": value }));
		const result = await requestAnalysis(options);
		expect(result).toMatchObject({ failure: { retryAfter: undefined } });
	},
);

test.each([
	["an HTML error", () => new Response("<h1>Bad gateway</h1>", { status: 502 }), 502],
	["a body without code", () => problem(500, { title: "x" }), 500],
	["a success that is not a graph", () => Response.json({ nodes: [] }), 500],
	["a success that is not JSON", () => new Response("ok"), 500],
	[
		"a graph with an unreadable date",
		() => Response.json(analysisOf("o/r", { generatedAt: "x" })),
		500,
	],
])("keeps only the status of %s", async (_name, response, status) => {
	answer(response);
	expect(await requestAnalysis(options)).toEqual({ ok: false, failure: { status } });
});

test.each([201, 204])(
	"a %i that is not an analysis is a failure of the service",
	async (status) => {
		answer(() => new Response(status === 204 ? null : "{}", { status }));
		expect(await requestAnalysis(options)).toEqual({ ok: false, failure: { status: 500 } });
	},
);

test("has no status nor code when the back does not answer, and does not retry", async () => {
	const fetch = vi.fn<() => Promise<Response>>(() => Promise.reject(new TypeError("fetch failed")));
	vi.stubGlobal("fetch", fetch);
	expect(await requestAnalysis(options)).toStrictEqual({ ok: false, failure: {} });
	expect(fetch).toHaveBeenCalledTimes(1);
});

test("gives up after a margin beyond the 35 s of the back", async () => {
	expect(BACKEND_TIMEOUT_MS).toBeGreaterThan(35_000);
	vi.stubGlobal(
		"fetch",
		(_url: string, { signal }: { signal: AbortSignal }) =>
			new Promise((_resolve, reject) => {
				signal.addEventListener("abort", () => reject(signal.reason));
			}),
	);
	expect(await requestAnalysis({ ...options, timeoutMs: 5 })).toEqual({ ok: false, failure: {} });
});
