/**
 * Runs `elkjs` in a Web Worker, browser only. The file served is `elk-worker.min.js` of the package,
 * byte for byte: `?url` copies it without bundling, as the licence section of ADR 0007 asks. It is
 * talked to directly, so that no other file of `elkjs` ends up in our bundles.
 */
import type { ElkNode } from "elkjs/lib/elk-api";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";

import type { LayoutEngine } from "./layout.ts";

type Answer = { id: number; data?: ElkNode; error?: unknown };

const LAYOUT = 1;

/** One worker per computation. Aborting `signal` terminates it, which stops the computation. */
export const workerEngine =
	(signal: AbortSignal): LayoutEngine =>
	(graph) =>
		new Promise((resolve, reject) => {
			signal.throwIfAborted();
			const worker = new Worker(workerUrl);
			const done = () => {
				worker.terminate();
				signal.removeEventListener("abort", abort);
			};
			const fail = (cause: unknown) => {
				done();
				reject(new Error("Graph layout failed", { cause }));
			};
			const abort = () => fail(signal.reason);
			signal.addEventListener("abort", abort);
			// Also when the script cannot be downloaded.
			worker.addEventListener("error", fail);
			worker.addEventListener("message", ({ data: answer }: MessageEvent<Answer>) => {
				if (answer.id !== LAYOUT) return;
				if (answer.error || !answer.data) return fail(answer.error);
				done();
				resolve(answer.data);
			});
			// The protocol of `elk-api.js`: declare the algorithm, then ask for the layout.
			for (const message of [
				{ id: 0, cmd: "register", algorithms: ["layered"] },
				{ id: LAYOUT, cmd: "layout", graph, layoutOptions: {}, options: {} },
			]) {
				// oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
				worker.postMessage(message);
			}
		});
