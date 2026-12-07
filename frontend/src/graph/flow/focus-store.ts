/**
 * Roving focus and selection, outside React state so that a key press re-renders the two nodes
 * concerned instead of the 300, and leaves the `nodes` array given to the library untouched.
 */
export type FocusState = { focused: string; selected: string | null };

export function createFocusStore(first: string) {
	let state: FocusState = { focused: first, selected: null };
	const listeners = new Set<() => void>();
	return {
		get: () => state,
		set(patch: Partial<FocusState>) {
			state = { ...state, ...patch };
			for (const listener of listeners) listener();
		},
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}

export type FocusStore = ReturnType<typeof createFocusStore>;
