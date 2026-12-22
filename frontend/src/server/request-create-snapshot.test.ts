import { afterEach, expect, test, vi } from "vitest";

import { CREATE_SNAPSHOT_TIMEOUT_MS, requestCreateSnapshot } from "./request-create-snapshot.ts";

afterEach(() => vi.unstubAllGlobals());

const ID = "0123456789abcdef0123456789abcdef";
const options = { baseUrl: "http://api", analysisId: ID, peer: "203.0.113.7" };
const reference = {
	id: "fedcba9876543210fedcba9876543210",
	createdAt: "2026-12-10T14:00:00Z",
	expiresAt: "2027-03-10T14:00:00Z",
};

function answer(response: () => Response) {
	const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
		Promise.resolve(response()),
	);
	vi.stubGlobal("fetch", fetch);
	return fetch;
}

const problem = (status: number, body: object, headers: Record<string, string> = {}) =>
	Response.json(body, { status, headers });

test.each([200, 201])(
	"asks with the reference and the visitor address only; %s is a link",
	async (status) => {
		const fetch = answer(() => Response.json(reference, { status }));
		expect(await requestCreateSnapshot(options)).toEqual({ ok: true, reference });
		expect(fetch).toHaveBeenCalledTimes(1);
		const [url, init] = fetch.mock.calls[0]!;
		expect(url).toBe("http://api/api/snapshots");
		expect(init.method).toBe("POST");
		expect(init.body).toBe(JSON.stringify({ analysisId: ID }));
		expect(init.headers).toEqual({
			"Content-Type": "application/json",
			"X-Client-IP": "203.0.113.7",
		});
		expect(init.redirect).toBe("error");
	},
);

test("relays status, code and retryAfter, never a text of the API", async () => {
	const body = { title: "Too many links", status: 429, code: "rate_limited" };
	answer(() => problem(429, body, { "Retry-After": "7200" }));
	const result = await requestCreateSnapshot(options);
	expect(result).toStrictEqual({
		ok: false,
		failure: { status: 429, code: "rate_limited", retryAfter: 7200 },
	});
	expect(JSON.stringify(result)).not.toMatch(/Too many links/);
});

test.each([
	[404, "analysis_expired"],
	[503, "snapshot_storage_full"],
] as const)("%s %s carries no retryAfter when the back gives none", async (status, code) => {
	answer(() => problem(status, { title: "x", status, code }));
	expect(await requestCreateSnapshot(options)).toStrictEqual({
		ok: false,
		failure: { status, code, retryAfter: undefined },
	});
});

test.each([
	["a success that is not a reference", () => Response.json({ id: ID })],
	["an unreadable body", () => new Response("<html>", { status: 201 })],
])("%s is a failure of the service", async (_, response) => {
	answer(response);
	expect(await requestCreateSnapshot(options)).toMatchObject({
		ok: false,
		failure: { status: 500 },
	});
});

// Lesson of request-snapshot: any 2xx whose body is not a reference is a 500, not its own status.
test.each([
	[201, () => Response.json({ id: ID }, { status: 201 })],
	[204, () => new Response(null, { status: 204 })],
	[200, () => Response.json({ ...reference, createdAt: "2026-12-10" }, { status: 200 })],
])("a %s whose body is not a reference is a 500", async (_status, response) => {
	answer(response);
	expect(await requestCreateSnapshot(options)).toStrictEqual({
		ok: false,
		failure: { status: 500, code: undefined, retryAfter: undefined },
	});
});

test("a reference with a key unknown to the contract is relayed without it", async () => {
	answer(() => Response.json({ ...reference, extra: 1 }, { status: 201 }));
	expect(await requestCreateSnapshot(options)).toStrictEqual({ ok: true, reference });
});

test("no answer is a failure without status", async () => {
	vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
	expect(await requestCreateSnapshot(options)).toStrictEqual({ ok: false, failure: {} });
});

test("an address that is not an IP is not forwarded", async () => {
	const fetch = answer(() => Response.json(reference, { status: 201 }));
	await requestCreateSnapshot({ ...options, peer: "not-an-address" });
	expect(fetch.mock.calls[0]![1].headers).toEqual({ "Content-Type": "application/json" });
});

test("gives the back less time than the browser waits", () => {
	expect(CREATE_SNAPSHOT_TIMEOUT_MS).toBeLessThan(20_000);
});
