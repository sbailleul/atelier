import { afterEach, expect, test, vi } from "vitest";

import { analysisOf, snapshotOf } from "../analysis/fixtures.ts";
import { requestSnapshot, SNAPSHOT_TIMEOUT_MS } from "./request-snapshot.ts";

afterEach(() => vi.unstubAllGlobals());

const ID = "0123456789abcdef0123456789abcdef";
const options = { baseUrl: "http://api", id: ID, peer: "203.0.113.7" };

function answer(response: () => Response) {
	const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
		Promise.resolve(response()),
	);
	vi.stubGlobal("fetch", fetch);
	return fetch;
}

const problem = (status: number, body: object, headers: Record<string, string> = {}) =>
	Response.json(body, { status, headers });

test("reads the snapshot with the address of the connection, and nothing else", async () => {
	const snapshot = snapshotOf(ID, analysisOf("o/r"));
	const fetch = answer(() => Response.json(snapshot));
	const result = await requestSnapshot({ ...options, contactEmail: "removal@example.test" });
	expect(result).toEqual({ ok: true, snapshot, contactEmail: "removal@example.test" });
	expect(fetch).toHaveBeenCalledTimes(1);
	const [url, init] = fetch.mock.calls[0]!;
	expect(url).toBe(`http://api/api/snapshots/${ID}`);
	expect(init.method).toBeUndefined();
	expect(init.body).toBeUndefined();
	expect(init.headers).toEqual({ "X-Client-IP": "203.0.113.7" });
});

test("relays status, code and retryAfter, never a text of the API", async () => {
	const body = { title: "Cannot verify", status: 503, code: "snapshot_unavailable" };
	answer(() => problem(503, body, { "Retry-After": "60" }));
	const result = await requestSnapshot(options);
	expect(result).toStrictEqual({
		ok: false,
		failure: { status: 503, code: "snapshot_unavailable", retryAfter: 60 },
	});
	expect(JSON.stringify(result)).not.toMatch(/Cannot verify/);
});

test("a not found carries no more than any other failure", async () => {
	answer(() => problem(404, { title: "Not found", status: 404, code: "snapshot_not_found" }));
	expect(await requestSnapshot(options)).toStrictEqual({
		ok: false,
		failure: { status: 404, code: "snapshot_not_found", retryAfter: undefined },
	});
});

test.each([
	["a document that is not a snapshot", () => Response.json({ id: ID })],
	[
		"the snapshot of another identifier",
		() => Response.json(snapshotOf("f".repeat(32), analysisOf("o/r"))),
	],
	["an unreadable body", () => new Response("<html>", { status: 200 })],
])("%s is a failure of the service", async (_name, response) => {
	answer(response);
	expect(await requestSnapshot(options)).toMatchObject({ ok: false, failure: { status: 500 } });
});

test.each([201, 204])(
	"a %i that is not the snapshot is a failure of the service",
	async (status) => {
		answer(() => new Response(status === 204 ? null : "{}", { status }));
		expect(await requestSnapshot(options)).toMatchObject({ ok: false, failure: { status: 500 } });
	},
);

test("an unreadable error body keeps its status", async () => {
	answer(() => new Response("<html>", { status: 502 }));
	expect(await requestSnapshot(options)).toMatchObject({ ok: false, failure: { status: 502 } });
});

test("no answer leaves no status", async () => {
	vi.stubGlobal("fetch", () => Promise.reject(new TypeError("connection refused")));
	expect(await requestSnapshot(options)).toStrictEqual({ ok: false, failure: {} });
});

test("gives up after 30 seconds, never follows a redirect", async () => {
	expect(SNAPSHOT_TIMEOUT_MS).toBe(30_000);
	const fetch = answer(() => Response.json(snapshotOf(ID, analysisOf("o/r"))));
	await requestSnapshot(options);
	const { redirect, signal } = fetch.mock.calls[0]![1];
	expect(redirect).toBe("error");
	expect(signal?.aborted).toBe(false);
});

test("a slow back is an absence of answer", async () => {
	vi.stubGlobal(
		"fetch",
		(_url: string, { signal }: RequestInit) =>
			new Promise((_resolve, reject) => {
				signal?.addEventListener("abort", () => reject(signal.reason));
			}),
	);
	expect(await requestSnapshot({ ...options, timeoutMs: 20 })).toStrictEqual({
		ok: false,
		failure: {},
	});
});
