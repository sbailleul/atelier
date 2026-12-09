/** What the screens say about a node: which words to use, never the words themselves. */
import type { AnalysisNode } from "./contract.ts";

export type NodeType =
	| "reusableWorkflow"
	| "action"
	| "localAction"
	| "containerImage"
	| "unknownType"
	| "other";

/** GitHub names are case insensitive. */
export const isLocal = ({ namespace }: AnalysisNode, repo: string) =>
	namespace?.toLowerCase() === repo.toLowerCase();

/** The type of a node as a dependency; `kind` is an open list. */
export function nodeType(node: AnalysisNode, repo: string): NodeType {
	switch (node.kind) {
		case "workflow":
			return "reusableWorkflow";
		case "action":
			return isLocal(node, repo) ? "localAction" : "action";
		case "container-image":
			return "containerImage";
		case "unknown":
			return "unknownType";
		default:
			return "other";
	}
}

/** Said for what is read from a repository; "local action" already says it. */
export function nodeOrigin(node: AnalysisNode, repo: string): "local" | "external" | undefined {
	const type = nodeType(node, repo);
	const said = type === "reusableWorkflow" || type === "action" || type === "other";
	if (!said || !node.namespace) return undefined;
	return isLocal(node, repo) ? "local" : "external";
}

const fullPath = ({ namespace, path }: AnalysisNode) => (path ? `${namespace}/${path}` : namespace);

/** Repository and file or directory of a node, when it has one. */
export const location = (node: AnalysisNode) => (node.namespace ? fullPath(node) : undefined);

/**
 * How a dependency is written: `owner/repo/path@ref`, `./path` inside the analyzed repository, or
 * the declaration as is for an image or an unknown reference. `name` is not used for the others:
 * it comes from the `name:` of the file, which does not say what is called.
 */
export function reference(node: AnalysisNode, repo: string): string {
	if (!node.namespace) return node.name;
	const requested = node.version?.requested;
	if (!requested && isLocal(node, repo)) return `./${node.path ?? ""}`;
	return requested ? `${fullPath(node)}@${requested}` : fullPath(node)!;
}

/** Entry points are known by their name, dependencies by their reference. */
export const label = (node: AnalysisNode, repo: string) =>
	node.entrypoint ? node.name : reference(node, repo);

/** Why a node could not be read, in the order of the hand-off. */
export const FAILURE_CAUSES = [
	"repository_not_found",
	"ref_not_found",
	"file_not_found",
	"access_denied",
	"unreadable",
	"parse_error",
	"file_too_large",
	"invalid_reference",
] as const;

/** What stops the walk: both a cause of a node and a value of `truncationCauses`. */
export const STOP_CAUSES = ["quota_exhausted", "depth_limit", "request_limit", "timeout"] as const;

const CAUSES = [...FAILURE_CAUSES, ...STOP_CAUSES] as const;

export type Cause = (typeof CAUSES)[number] | "unknown";

/** Three ways of being unreadable share one short status. */
export type ShortStatus =
	| Exclude<Cause, "parse_error" | "file_too_large">
	| "containerImage"
	| "omitted";

export type NodeState =
	/** `omitted`: some of its dependencies are not shown, because of a bound. */
	| { kind: "analyzed"; omitted: boolean }
	/** An image is never read: this is expected, not something missing. */
	| { kind: "image" }
	| { kind: "missing"; cause: Cause };

export function nodeState({ status, reason, omittedEdges = 0 }: AnalysisNode): NodeState {
	if (status === "analyzed") return { kind: "analyzed", omitted: omittedEdges > 0 };
	if (reason === "not_followed") return { kind: "image" };
	return { kind: "missing", cause: CAUSES.find((cause) => cause === reason) ?? "unknown" };
}

/** The status written in the graph and the list; none for a node analyzed in full. */
export function shortStatus(node: AnalysisNode): ShortStatus | undefined {
	const state = nodeState(node);
	if (state.kind === "analyzed") return state.omitted ? "omitted" : undefined;
	if (state.kind === "image") return "containerImage";
	const { cause } = state;
	return cause === "parse_error" || cause === "file_too_large" ? "unreadable" : cause;
}

/** The shape that goes with a status, to tell it without the color: none for an image. */
export type Mark = "missing" | "omitted";

export function nodeMark(node: AnalysisNode): Mark | undefined {
	const state = nodeState(node);
	if (state.kind === "analyzed") return state.omitted ? "omitted" : undefined;
	return state.kind === "missing" ? "missing" : undefined;
}

/** The address comes from the answer: only a page of GitHub over HTTPS becomes a link. */
export function githubUrl(url: string | undefined): string | undefined {
	if (!url?.startsWith("https://github.com/")) return undefined;
	try {
		const parsed = new URL(url);
		const expected = parsed.origin === "https://github.com" && !parsed.username && !parsed.password;
		return expected ? parsed.href : undefined;
	} catch {
		return undefined;
	}
}
