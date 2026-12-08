/**
 * The node whose links stand out: the one under the mouse or holding the keyboard focus, whichever
 * came last, and otherwise the selected one, which is all a touch screen has.
 */
import type { Selection, Store } from "../analysis/store.ts";

type Source = "hover" | "focus";

export function createHighlight(selection: Store<Selection>) {
	const pointed: Partial<Record<Source, string>> = {};
	let latest: Source = "hover";
	const listeners = new Set<() => void>();

	function set(source: Source, id: string | undefined) {
		if (pointed[source] === id && (id === undefined || latest === source)) return;
		pointed[source] = id;
		if (id !== undefined) latest = source;
		for (const listener of listeners) listener();
	}

	return {
		get: (): string | undefined =>
			pointed[latest] ?? pointed.hover ?? pointed.focus ?? selection.get()?.id,
		hover: (id: string | undefined) => set("hover", id),
		focus: (id: string | undefined) => set("focus", id),
		subscribe(listener: () => void) {
			listeners.add(listener);
			const unsubscribe = selection.subscribe(listener);
			return () => {
				listeners.delete(listener);
				unsubscribe();
			};
		},
	};
}

export type Highlight = ReturnType<typeof createHighlight>;
