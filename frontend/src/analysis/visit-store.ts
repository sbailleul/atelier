/**
 * What one visit remembers, in memory only: the answers already received, so that going back and
 * forward shows them without a new call, and the last address sent, to prefill the field.
 * Only written from the browser (effects and events), never during server rendering.
 */
import type { AnalysisResult } from "./contract.ts";
import { parseRepositoryUrl, repositoryUrl } from "./repository.ts";

/** Above the 40 s the front server gives the back. */
export const BROWSER_TIMEOUT_MS = 45_000;

export type Outcome = { result: AnalysisResult; receivedAt: number };

export type Analyze = (repo: string, signal: AbortSignal) => Promise<AnalysisResult>;

type Entry = { watchers: number; outcome?: Outcome; pending?: AbortController };

export type VisitStore = ReturnType<typeof createVisitStore>;

/** The two views of a result, the graph first. */
export const VIEWS = ["graph", "list"] as const;
export type View = (typeof VIEWS)[number];

export function createVisitStore(analyze: Analyze, timeoutMs = BROWSER_TIMEOUT_MS) {
	const entries = new Map<string, Entry>();
	const listeners = new Set<() => void>();
	let lastUrl = "";
	let view: View = "graph";

	const notify = () => {
		for (const listener of listeners) listener();
	};

	// GitHub names are case insensitive.
	const entryOf = (repo: string) => {
		const key = repo.toLowerCase();
		let entry = entries.get(key);
		if (!entry) entries.set(key, (entry = { watchers: 0 }));
		return entry;
	};

	const start = (repo: string, entry: Entry) => {
		const controller = new AbortController();
		entry.pending = controller;
		const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]);
		const settle = (result: AnalysisResult) => {
			// Abandoned: a late answer is ignored.
			if (entry.pending !== controller) return;
			entry.pending = undefined;
			entry.outcome = { result, receivedAt: Date.now() };
			notify();
		};
		analyze(repo, signal).then(settle, () => settle({ ok: false, failure: {} }));
	};

	return {
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},

		outcome: (repo: string) => entries.get(repo.toLowerCase())?.outcome,

		/**
		 * Declares that `repo` is on screen: starts its analysis unless an answer or a call exists.
		 * The returned function abandons the wait once nothing shows it any more.
		 */
		watch(repo: string) {
			const entry = entryOf(repo);
			entry.watchers += 1;
			if (!entry.outcome && !entry.pending) start(repo, entry);
			return () => {
				entry.watchers -= 1;
				// Deferred: React in strict mode releases and watches again at once.
				queueMicrotask(() => {
					if (entry.watchers > 0 || !entry.pending) return;
					entry.pending.abort();
					entry.pending = undefined;
				});
			};
		},

		/** An explicit new request of the visitor: forgets the answer. One call at a time. */
		refresh(repo: string) {
			const entry = entryOf(repo);
			entry.outcome = undefined;
			if (entry.watchers > 0 && !entry.pending) start(repo, entry);
			notify();
		},

		sent(url: string) {
			lastUrl = url;
		},

		lastUrl: () => lastUrl,

		/** The view the visitor last picked, kept for the visit only. */
		view: () => view,

		show(next: View) {
			view = next;
		},

		/** The address of `repo` as the visitor last typed it, or its canonical form. */
		urlOf(repo: string) {
			const parsed = parseRepositoryUrl(lastUrl);
			return "repo" in parsed && parsed.repo === repo ? lastUrl : repositoryUrl(repo);
		},
	};
}
