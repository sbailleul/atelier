import { expect, test, vi } from "vitest";

import type { AnalysisResult } from "./contract.ts";
import { analysisOf } from "./fixtures.ts";
import { type Analyze, createVisitStore } from "./visit-store.ts";

const success: AnalysisResult = { ok: true, analysis: analysisOf("o/r") };
const busy: AnalysisResult = { ok: false, failure: { status: 503, code: "busy" } };

/** Every call stays pending until the test answers it. */
function fakeBack() {
	const calls: { signal: AbortSignal; answer: (result: AnalysisResult) => void }[] = [];
	const analyze = vi.fn<Analyze>(
		(_repo, signal) =>
			new Promise<AnalysisResult>((resolve, reject) => {
				calls.push({ signal, answer: resolve });
				signal.addEventListener("abort", () => reject(signal.reason));
			}),
	);
	return { analyze, calls };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

test.each([success, busy])("keeps an answer and never asks again by itself", async (result) => {
	const { analyze, calls } = fakeBack();
	const store = createVisitStore(analyze);
	const release = store.watch("o/r");
	calls[0]!.answer(result);
	await settled();
	release();
	await settled();
	// Back, then forward.
	store.watch("O/R");
	expect(store.outcome("o/r")?.result).toBe(result);
	expect(analyze).toHaveBeenCalledTimes(1);
});

test("makes one call when React releases and watches at once", async () => {
	const { analyze, calls } = fakeBack();
	const store = createVisitStore(analyze);
	store.watch("o/r")();
	store.watch("o/r");
	await settled();
	expect(analyze).toHaveBeenCalledTimes(1);
	expect(calls[0]!.signal.aborted).toBe(false);
});

test("abandons the wait when the page is left, and ignores a late answer", async () => {
	const { analyze, calls } = fakeBack();
	const store = createVisitStore(analyze);
	store.watch("o/r")();
	await settled();
	expect(calls[0]!.signal.aborted).toBe(true);
	calls[0]!.answer(success);
	await settled();
	expect(store.outcome("o/r")).toBeUndefined();
	store.watch("o/r");
	expect(analyze).toHaveBeenCalledTimes(2);
});

test("asks again on an explicit request, one call at a time", async () => {
	const { analyze, calls } = fakeBack();
	const store = createVisitStore(analyze);
	store.watch("o/r");
	store.refresh("o/r");
	expect(analyze).toHaveBeenCalledTimes(1);
	calls[0]!.answer(busy);
	await settled();
	store.refresh("o/r");
	expect(store.outcome("o/r")).toBeUndefined();
	expect(analyze).toHaveBeenCalledTimes(2);
});

test("does not call for a page that is not shown", () => {
	const { analyze } = fakeBack();
	createVisitStore(analyze).refresh("o/r");
	expect(analyze).not.toHaveBeenCalled();
});

test("reports an absence of answer when the browser gives up or the call fails", async () => {
	const { analyze } = fakeBack();
	const slow = createVisitStore(analyze, 5);
	slow.watch("o/r");
	await vi.waitFor(() => expect(slow.outcome("o/r")?.result).toEqual({ ok: false, failure: {} }));

	const broken = createVisitStore(() => Promise.reject(new Error("offline")));
	broken.watch("o/r");
	await settled();
	expect(broken.outcome("o/r")?.result).toEqual({ ok: false, failure: {} });
});

test("prefills with the address as typed", () => {
	const store = createVisitStore(fakeBack().analyze);
	expect(store.urlOf("o/r")).toBe("https://github.com/o/r");
	store.sent("https://github.com/o/r.git");
	expect(store.urlOf("o/r")).toBe("https://github.com/o/r.git");
	expect(store.urlOf("o/other")).toBe("https://github.com/o/other");
});
