import type { Graph } from "./model.ts";

const NAVIGATION_KEYS = ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"] as const;
export type NavigationKey = (typeof NAVIGATION_KEYS)[number];

export function isNavigationKey(key: string): key is NavigationKey {
	return (NAVIGATION_KEYS as readonly string[]).includes(key);
}

/**
 * Roving focus of the design: right goes to the first child, left to the parent, up and down to
 * the previous and next sibling, Home and End to the first and last node. Neighbours are taken in
 * the order of `nodes`. Works on the data, never on the DOM, so unmounted nodes stay reachable.
 */
export function createNavigator({ nodes, edges }: Graph) {
	const index = new Map(nodes.map((node, position) => [node.id, position]));
	const children = new Map(nodes.map((node) => [node.id, new Set<string>()]));
	const parents = new Map(nodes.map((node) => [node.id, new Set<string>()]));
	for (const { from, to } of edges) {
		if (from === to) continue;
		children.get(from)?.add(to);
		parents.get(to)?.add(from);
	}
	const ordered = (ids: Iterable<string>) =>
		[...ids].toSorted((a, b) => (index.get(a) ?? 0) - (index.get(b) ?? 0));
	const entrypoints = nodes.filter((node) => node.entrypoint).map((node) => node.id);

	/** `cameFrom` is the parent the user went down from, preferred over the first one. */
	return function move(current: string, key: NavigationKey, cameFrom?: string): string {
		if (key === "Home") return nodes[0]?.id ?? current;
		if (key === "End") return nodes.at(-1)?.id ?? current;
		if (key === "ArrowRight") return ordered(children.get(current) ?? [])[0] ?? current;
		const ownParents = parents.get(current) ?? new Set<string>();
		const parent =
			cameFrom !== undefined && ownParents.has(cameFrom) ? cameFrom : ordered(ownParents)[0];
		if (key === "ArrowLeft") return parent ?? current;
		const siblings = parent === undefined ? entrypoints : ordered(children.get(parent) ?? []);
		const position = siblings.indexOf(current);
		if (position < 0) return current;
		return siblings[position + (key === "ArrowDown" ? 1 : -1)] ?? current;
	};
}
