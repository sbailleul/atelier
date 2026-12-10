/**
 * Search and filters over the nodes of a result, shared by the graph and the list. Nothing is
 * hidden or sorted: what matches is listed in the order of `nodes`.
 */
import type { AnalysisNode } from "./contract.ts";
import { location, nodeMark, type NodeType, nodeType, reference } from "./node-facts.ts";

/** What the detail of a node writes as its type. */
export type SearchType = "entryPoint" | NodeType;

const SEARCH_TYPES: readonly SearchType[] = [
	"entryPoint",
	"reusableWorkflow",
	"action",
	"localAction",
	"containerImage",
	"unknownType",
	"other",
];

export type Criteria = {
	text: string;
	/** Every type when empty. */
	type: SearchType | "";
	/** Only what is marked: not analyzed, or with omitted dependencies. An image is not. */
	limitedOnly: boolean;
};

export const NO_CRITERIA: Criteria = { text: "", type: "", limitedOnly: false };

export const isSearching = ({ text, type, limitedOnly }: Criteria) =>
	text.trim() !== "" || type !== "" || limitedOnly;

export const searchType = (node: AnalysisNode, repo: string): SearchType =>
	node.entrypoint ? "entryPoint" : nodeType(node, repo);

/** The types a result holds: no filter that could only find nothing. */
export function searchTypes(nodes: readonly AnalysisNode[], repo: string): SearchType[] {
	const present = new Set(nodes.map((node) => searchType(node, repo)));
	return SEARCH_TYPES.filter((type) => present.has(type));
}

/** Without case nor accents. */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word of the text is found in the name, the repository, the path or the version. */
export function searchNodes(
	nodes: readonly AnalysisNode[],
	repo: string,
	{ text, type, limitedOnly }: Criteria,
): AnalysisNode[] {
	const words = fold(text).split(/\s+/).filter(Boolean);
	return nodes.filter((node) => {
		if (type && searchType(node, repo) !== type) return false;
		if (limitedOnly && !nodeMark(node)) return false;
		const facts = [node.name, reference(node, repo), location(node), node.version?.requested];
		const found = fold(facts.filter(Boolean).join("\n"));
		return words.every((word) => found.includes(word));
	});
}
