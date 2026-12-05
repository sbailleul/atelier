import { afterEach, expect, test, vi } from "vitest";
import { fetchHealth } from "./fetch-health";

afterEach(() => vi.unstubAllGlobals());

test("returns the backend status", async () => {
	vi.stubGlobal("fetch", async () => Response.json({ status: "ok" }));
	expect(await fetchHealth("http://api")).toBe("ok");
});

test("reports an unreachable backend", async () => {
	vi.stubGlobal("fetch", async () => {
		throw new Error("refused");
	});
	expect(await fetchHealth("http://api")).toBe("indisponible");
});

test("reports an error response", async () => {
	vi.stubGlobal("fetch", async () =>
		Response.json({ status: "ok" }, { status: 500 }),
	);
	expect(await fetchHealth("http://api")).toBe("indisponible");
});

test("reports a response without a status", async () => {
	vi.stubGlobal("fetch", async () => Response.json({}));
	expect(await fetchHealth("http://api")).toBe("indisponible");
});
