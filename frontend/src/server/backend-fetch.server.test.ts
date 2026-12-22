import { afterEach, expect, test, vi } from "vitest";

import { backendFetch } from "./backend-fetch.server.ts";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

const ID = "0123456789abcdef0123456789abcdef";

function answer(response: () => Response | Promise<Response>) {
	const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
		response(),
	);
	vi.stubGlobal("fetch", fetch);
	return fetch;
}

test("prefixes the host given by the caller, which wins over the environment", async () => {
	vi.stubEnv("BACKEND_URL", "http://from-env");
	const fetch = answer(() => Response.json({ status: "ok" }));
	await backendFetch("/api/health", { baseUrl: "http://api" });
	expect(fetch.mock.calls[0]![0]).toBe("http://api/api/health");
});

test("defaults to the host of the back from the environment", async () => {
	vi.stubEnv("BACKEND_URL", "http://from-env");
	const fetch = answer(() => Response.json({}));
	await backendFetch("/api/health");
	expect(fetch.mock.calls[0]![0]).toBe("http://from-env/api/health");
});

test("returns data, status and headers of a success", async () => {
	answer(() => Response.json({ id: ID }, { status: 201, headers: { "Retry-After": "7" } }));
	const result = await backendFetch<{ data: unknown; status: number; headers: Headers }>("/x", {
		baseUrl: "http://api",
	});
	expect(result.data).toEqual({ id: ID });
	expect(result.status).toBe(201);
	expect(result.headers.get("retry-after")).toBe("7");
});

test.each([400, 404, 429, 500, 503])("does not throw on the status %i", async (status) => {
	answer(() => Response.json({ code: "any_code" }, { status }));
	const result = await backendFetch<{ data: unknown; status: number }>("/x", {
		baseUrl: "http://api",
	});
	expect(result).toMatchObject({ status, data: { code: "any_code" } });
});

test("an unreadable body gives no data, and no error", async () => {
	answer(() => new Response("<html>bad gateway</html>", { status: 502 }));
	const result = await backendFetch<{ data: unknown; status: number }>("/x", {
		baseUrl: "http://api",
	});
	expect(result.status).toBe(502);
	expect(result.data).toBeUndefined();
});

test("a body cut by the timeout is an absence of answer: the error comes up", async () => {
	const controller = new AbortController();
	const cut = new Error("aborted");
	answer(() => {
		const response = new Response("{}");
		vi.spyOn(response, "json").mockImplementation(() => {
			controller.abort();
			return Promise.reject(cut);
		});
		return response;
	});
	await expect(
		backendFetch("/x", { baseUrl: "http://api", signal: controller.signal }),
	).rejects.toBe(cut);
});

test("the error of fetch comes up unchanged, with nothing added", async () => {
	const failure = new TypeError("fetch failed");
	vi.stubGlobal("fetch", () => Promise.reject(failure));
	await expect(backendFetch(`/api/snapshots/${ID}`, { baseUrl: "http://api" })).rejects.toBe(
		failure,
	);
});

test("never follows a redirect, whatever the caller asks", async () => {
	const fetch = answer(() => Response.json({}));
	await backendFetch("/x", { baseUrl: "http://api", redirect: "follow" });
	expect(fetch.mock.calls[0]![1].redirect).toBe("error");
});

test("keeps the signal, the headers and the body of the caller, and not `baseUrl`", async () => {
	const fetch = answer(() => Response.json({}));
	const signal = AbortSignal.timeout(1000);
	await backendFetch("/x", {
		baseUrl: "http://api",
		method: "POST",
		headers: { "Content-Type": "application/json", "X-Client-IP": "203.0.113.7" },
		body: "{}",
		signal,
	});
	const init = fetch.mock.calls[0]![1];
	expect(init).toEqual({
		method: "POST",
		headers: { "Content-Type": "application/json", "X-Client-IP": "203.0.113.7" },
		body: "{}",
		signal,
		redirect: "error",
	});
});

test("leaves out the method `GET`, the default of fetch", async () => {
	const fetch = answer(() => Response.json({}));
	await backendFetch("/x", { baseUrl: "http://api", method: "GET" });
	expect(fetch.mock.calls[0]![1].method).toBeUndefined();
});

test("logs nothing, even on a failure", async () => {
	const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
		vi.spyOn(console, name).mockImplementation(() => undefined),
	);
	answer(() => new Response("not json", { status: 500 }));
	await backendFetch(`/api/snapshots/${ID}`, { baseUrl: "http://api" });
	vi.stubGlobal("fetch", () => Promise.reject(new Error("down")));
	await backendFetch(`/api/snapshots/${ID}`, { baseUrl: "http://api" }).catch(() => undefined);
	for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});
