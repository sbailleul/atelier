import { describe, expect, it, vi } from "vitest";

import { createStore, type Selection } from "../analysis/store.ts";
import { createHighlight } from "./highlight.ts";

function setup() {
	const selection = createStore<Selection>(null);
	return { selection, highlight: createHighlight(selection) };
}

describe("createHighlight", () => {
	it("has nothing to show at first", () => {
		expect(setup().highlight.get()).toBeUndefined();
	});

	it("falls back on the selected node", () => {
		const { selection, highlight } = setup();
		selection.set({ id: "selected" });
		expect(highlight.get()).toBe("selected");
	});

	it("puts the hover and the focus before the selection, as long as they last", () => {
		const { selection, highlight } = setup();
		selection.set({ id: "selected" });
		highlight.hover("hovered");
		expect(highlight.get()).toBe("hovered");
		highlight.hover(undefined);
		highlight.focus("focused");
		expect(highlight.get()).toBe("focused");
		highlight.focus(undefined);
		expect(highlight.get()).toBe("selected");
	});

	it("follows the latest of the hover and the focus, then the one that remains", () => {
		const { highlight } = setup();
		highlight.hover("a");
		highlight.focus("b");
		expect(highlight.get()).toBe("b");
		// The mouse moves again over the node it was already on.
		highlight.hover("a");
		expect(highlight.get()).toBe("a");
		highlight.hover(undefined);
		expect(highlight.get()).toBe("b");
		highlight.hover("a");
		highlight.focus(undefined);
		expect(highlight.get()).toBe("a");
	});

	it("tells its subscribers of changes only, the selection included", () => {
		const { selection, highlight } = setup();
		const listener = vi.fn<() => void>();
		const unsubscribe = highlight.subscribe(listener);
		highlight.hover("a");
		highlight.hover("a");
		highlight.focus(undefined);
		expect(listener).toHaveBeenCalledTimes(1);
		selection.set({ id: "b" });
		expect(listener).toHaveBeenCalledTimes(2);
		unsubscribe();
		highlight.hover("c");
		selection.set(null);
		expect(listener).toHaveBeenCalledTimes(2);
	});
});
