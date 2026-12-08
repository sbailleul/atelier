import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { workerEngine } from "./layout-worker.ts";

/** Stands in for the browser's `Worker`: records what it receives and answers on demand. */
class FakeWorker extends EventTarget {
	static last: FakeWorker;
	sent: { id: number; cmd: string }[] = [];
	terminate = vi.fn<() => void>();

	constructor() {
		super();
		FakeWorker.last = this;
	}

	postMessage(message: { id: number; cmd: string }) {
		this.sent.push(message);
	}

	answer(data: unknown) {
		this.dispatchEvent(Object.assign(new Event("message"), { data }));
	}
}

beforeEach(() => vi.stubGlobal("Worker", FakeWorker));
afterEach(() => vi.unstubAllGlobals());

const graph = { id: "root" };

test("declares the algorithm, asks for the layout, then ends the worker", async () => {
	const result = workerEngine(new AbortController().signal)(graph);
	const worker = FakeWorker.last;
	expect(worker.sent.map((message) => message.cmd)).toEqual(["register", "layout"]);
	// The answer to the registration is not the layout.
	worker.answer({ id: 0 });
	expect(worker.terminate).not.toHaveBeenCalled();
	worker.answer({ id: 1, data: { id: "root", children: [] } });
	await expect(result).resolves.toEqual({ id: "root", children: [] });
	expect(worker.terminate).toHaveBeenCalledTimes(1);
});

test("terminates a computation nobody waits for any more", async () => {
	const controller = new AbortController();
	const result = workerEngine(controller.signal)(graph);
	controller.abort();
	await expect(result).rejects.toThrow("Graph layout failed");
	expect(FakeWorker.last.terminate).toHaveBeenCalledTimes(1);
});

test.each([
	["an error of the engine", (worker: FakeWorker) => worker.answer({ id: 1, error: {} })],
	["a script that cannot load", (worker: FakeWorker) => worker.dispatchEvent(new Event("error"))],
])("fails on %s", async (_name, fail) => {
	const result = workerEngine(new AbortController().signal)(graph);
	fail(FakeWorker.last);
	await expect(result).rejects.toThrow("Graph layout failed");
	expect(FakeWorker.last.terminate).toHaveBeenCalled();
});
