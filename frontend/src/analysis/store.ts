/**
 * A value outside React state: each subscriber reads only what concerns it, so that a selection or a
 * key press re-renders two nodes or two rows instead of all of them.
 */
export function createStore<T>(initial: T) {
	let state = initial;
	const listeners = new Set<() => void>();
	return {
		get: () => state,
		set(next: T) {
			if (Object.is(next, state)) return;
			state = next;
			for (const listener of listeners) listener();
		},
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
	};
}

export type Store<T> = ReturnType<typeof createStore<T>>;

/**
 * The selected node, shared by the graph and the list. `row` is the occurrence of the list that was
 * activated; without it, the list opens the first one.
 */
export type Selection = { id: string; row?: string } | null;
