/** What a node of the graph writes and how it is named, from the same facts as the list. */
import type { AnalysisNode } from "../analysis/contract.ts";
import type { AnalysisIndex } from "../analysis/dependency-tree.ts";
import {
	type Mark,
	nodeMark,
	nodeState,
	nodeType,
	reference,
	shortStatus,
} from "../analysis/node-facts.ts";
import type { Messages } from "../i18n/en.ts";

export type NodeText = {
	/** "Entry point" or the type. */
	kind: string;
	name: string;
	/** File of an entry point; repository and version of a dependency. */
	place?: string;
	status?: string;
	/** The shape drawn on the corner of the card. */
	mark?: Mark;
	cycle?: string;
	/** The accessible name: everything the frame tells about the node. */
	label: string;
};

/** The state of a node, as said in its accessible name and when it is selected. */
export function stateText(t: Messages, node: AnalysisNode) {
	const facts = nodeState(node);
	if (facts.kind === "analyzed") return facts.omitted ? t.stateOmitted : t.stateAnalyzed;
	return facts.kind === "image" ? t.stateImage : t.stateNotAnalyzed(t.causes[facts.cause]);
}

export function nodeText(
	t: Messages,
	node: AnalysisNode,
	repo: string,
	index: AnalysisIndex,
): NodeText {
	const { entrypoint, namespace } = node;
	const requested = node.version?.requested;
	const type = nodeType(node, repo);
	const status = shortStatus(node);
	const self = index.callees(node.id).some((link) => link.node.id === node.id);
	// The reference without its version, which is said on its own.
	const named = entrypoint
		? node.name
		: reference({ ...node, version: undefined }, requested ? "" : repo);
	// The card writes the title: the name holds it too (WCAG 2.5.3), before the reference.
	const titled = !named.includes(node.name);
	const parts = [
		t.nodeName(entrypoint ? t.workflowType : t.types[type], titled ? node.name : named),
		...(titled ? [named] : []),
		// The file written on the card, which tells two workflows of the same name apart.
		...(entrypoint && node.path && node.path !== node.name ? [node.path] : []),
		...(requested ? [t.nodeVersion(requested)] : []),
		entrypoint ? t.nodeEntryPoint : t.calledByNodes(index.callers(node.id).length),
		stateText(t, node),
		...(self ? [t.cycleSelf] : index.inCycle(node.id) ? [t.partOfCycle] : []),
	];
	const repository = namespace && [namespace, requested && `@${requested}`].filter(Boolean);
	return {
		kind: entrypoint ? t.entryPoint : type === "reusableWorkflow" ? t.reusableShort : t.types[type],
		name: node.name,
		place: entrypoint ? node.path : repository ? repository.join(" ") : undefined,
		status: status && t.statuses[status],
		mark: nodeMark(node),
		cycle: self ? t.cycleSelf : undefined,
		label: parts.join(", "),
	};
}
