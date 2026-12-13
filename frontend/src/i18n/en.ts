import type { Cause, NodeType, ShortStatus } from "../analysis/node-facts.ts";
import type { UrlError } from "../analysis/repository.ts";
import type { ErrorTexts } from "./errors.ts";
import { pluralFor } from "./format.ts";
import type { ShareFailureTexts } from "./share-errors.ts";
import type { SnapshotFailureTexts } from "./snapshot-errors.ts";

const { number, plural } = pluralFor("en");

const tryAgain = "Try again";
const analyze = "Analyze";
const analyzeAnother = "Analyze another repository";
const failed = "Analysis failed";
const reload = "Reload page";

const errors: ErrorTexts = {
	invalid_address: {
		title: "Invalid address",
		heading: () => "This address does not point to a repository",
		message: () => "No analysis was started. Enter a repository URL.",
		action: analyze,
	},
	repository_not_found: {
		title: "Repository not accessible",
		heading: (repo) => `Could not read ${repo}`,
		message: () =>
			"This repository does not exist or is private. Check the spelling; only public repositories are supported.",
		action: analyze,
	},
	provider_access_denied: {
		title: "Access denied",
		heading: (repo) => `GitHub denied access to ${repo}`,
		message: () =>
			"The repository could not be read. Check the address or analyze another repository.",
		action: analyze,
	},
	no_workflows: {
		title: "No workflows",
		heading: (repo) => `${repo} has no workflows`,
		message: () => "We found no YAML file in .github/workflows on the default branch.",
		action: analyzeAnother,
	},
	rate_limited: {
		title: "Analysis limit reached",
		heading: () => "Wait before your next analysis",
		message: ({ time }) =>
			`The service allows 3 analyses in a row, then one every 6 minutes. ${
				time ? `Try again after ${time} (local time).` : "Try again in a few minutes."
			}`,
		action: tryAgain,
	},
	provider_quota_exhausted: {
		title: "GitHub quota reached",
		heading: () => "Analysis is temporarily unavailable",
		message: ({ time }) =>
			`The limit of requests to GitHub has been reached. ${
				time ? `Try again after ${time} (local time).` : "Try again later."
			}`,
		action: tryAgain,
	},
	busy: {
		title: "Service busy",
		heading: () => "Too many analyses are running",
		message: ({ seconds }) =>
			seconds === undefined
				? "Try again in a moment."
				: plural(seconds, {
						one: (n) => `Try again in ${n} second.`,
						other: (n) => `Try again in ${n} seconds.`,
					}),
		action: tryAgain,
	},
	analysis_timeout: {
		title: "Analysis took too long",
		heading: () => "Nothing could be read in time",
		message: () => "The analysis stopped after 30 seconds. Try again in a moment.",
		action: tryAgain,
	},
	provider_error: {
		title: failed,
		heading: () => "GitHub sent an unexpected response",
		message: () => "The repository could not be read. Try again in a moment.",
		action: tryAgain,
	},
	invalid_request: {
		title: failed,
		heading: () => "The request was not understood",
		message: () => "Reload the page, then try again.",
		action: reload,
	},
	internal_error: {
		title: failed,
		heading: () => "Something went wrong",
		message: () => "The service ran into an error. Your input has been kept.",
		action: tryAgain,
	},
	no_response: {
		title: failed,
		heading: () => "The service is not responding",
		message: () => "The service did not respond. Your input has been kept.",
		action: tryAgain,
	},
};

const unavailable = "Snapshot unavailable";
const linkKept = "The link is not lost: ";

const snapshotErrors: SnapshotFailureTexts = {
	not_found: {
		title: "Snapshot not found",
		heading: "This link does not lead to a snapshot",
		message: () =>
			"No snapshot is available at this address. Check that you have the whole address.",
		action: "Analyze a repository",
	},
	unavailable: {
		title: unavailable,
		heading: "The snapshot cannot be checked right now",
		message: ({ time }) =>
			`We cannot check that the repositories it shows are still public. ${linkKept}${
				time ? `try again after ${time} (local time).` : "try again later."
			}`,
		action: tryAgain,
	},
	limited: {
		title: "Viewing limit reached",
		heading: "Wait before opening this snapshot",
		message: ({ time }) =>
			`Too many snapshots were viewed from your connection. ${linkKept}${
				time ? `try again after ${time} (local time).` : "try again later."
			}`,
		action: tryAgain,
	},
	failed: {
		title: unavailable,
		heading: "Could not display the snapshot",
		message: () =>
			"The service did not respond as expected. The link is unchanged: try again in a moment.",
		action: tryAgain,
	},
};

const shareErrors: ShareFailureTexts = {
	error: {
		title: "The link was not created",
		message: () => "Try again in a moment. The result is still displayed.",
		action: tryAgain,
	},
	limited: {
		title: "Link limit reached",
		message: ({ time }) =>
			time ? `You can create a link after ${time} (local time).` : "Try again later.",
		action: tryAgain,
	},
	stale: {
		title: "This result can no longer be shared",
		message: () =>
			"The service only keeps it for a limited time. Run the analysis again, then create the link: the result may differ, and the new run counts toward the analysis limit.",
		action: "Run analysis again",
	},
	full: {
		title: "No new links for now",
		message: () => "The service has no room for new links. Existing links still work.",
		action: tryAgain,
	},
};

const fieldErrors: Record<UrlError, string> = {
	invalid_repository_url: "Error: enter a URL like https://github.com/owner/repo.",
	unsupported_host:
		"Error: only github.com repositories are supported. Enter a URL like https://github.com/owner/repo.",
};

const types: Record<NodeType, string> = {
	reusableWorkflow: "Reusable workflow",
	action: "Action",
	localAction: "Local action",
	containerImage: "Container image",
	unknownType: "Unknown type",
	other: "Other",
};

const origins = {
	external: "external repository",
	local: "local to this repository",
};

const statuses: Record<ShortStatus, string> = {
	repository_not_found: "Repository not accessible",
	ref_not_found: "Version not found",
	file_not_found: "File not found",
	access_denied: "Access denied by GitHub",
	unreadable: "Unreadable",
	invalid_reference: "Unrecognized reference",
	quota_exhausted: "Not analyzed: GitHub quota",
	depth_limit: "Not analyzed: maximum depth",
	request_limit: "Not analyzed: maximum number of requests",
	timeout: "Not analyzed: time limit",
	unknown: "Not analyzed",
	containerImage: "Content not analyzed: container image",
	omitted: "Dependencies omitted",
};

const causes: Record<Cause, string> = {
	repository_not_found: "repository not accessible (it does not exist or is private)",
	ref_not_found: "version not found in the repository",
	file_not_found: "file not found in the repository",
	access_denied: "access denied by GitHub",
	unreadable: "the file could not be read",
	parse_error: "invalid YAML",
	file_too_large: "the file is too large",
	invalid_reference: "unrecognized reference",
	depth_limit: "maximum depth reached",
	request_limit: "maximum number of requests reached",
	timeout: "time limit exceeded",
	quota_exhausted: "GitHub quota reached",
	unknown: "unknown reason",
};

/** Reference dictionary (American English): its type is what every other one must satisfy. */
export const en = {
	languageGroup: "Language",
	languageAnnouncement: "Language: English.",
	notFoundTitle: "Page not found",
	notFoundHome: "Back to home",
	crashTitle: "Something went wrong",
	reloadPage: reload,

	homeTitle: "Understand a repository's workflows",
	homeIntro:
		"Enter the URL of a public repository to see its workflows and the actions and workflows they reuse.",
	fieldLabel: "GitHub repository URL",
	fieldHelp: "Public repository. Example: https://github.com/owner/repo",
	fieldPlaceholder: "https://github.com/…",
	analyze,
	noScript: "JavaScript is required to analyze a repository.",
	fieldErrors,

	pendingTitle: "Analysis in progress",
	pendingMessage: "Reading workflows and dependencies… This may take a moment.",
	pendingDocumentTitle: (repo: string) => `Analyzing ${repo}`,
	cancel: "Cancel",
	errors,

	partialTitle: "Partial result",
	partialDocumentTitle: (repo: string) => `${repo}, partial result`,
	resultSource: (branch: string, commit: string) => `Branch ${branch} · commit ${commit}`,
	analyzedOn: (date: string, time: string) => `Analyzed on ${date} at ${time}`,
	analyzeAnother,
	workflows: (count: number) =>
		plural(count, { one: (n) => `${n} workflow`, other: (n) => `${n} workflows` }),
	/** Agrees with `total`. */
	workflowsShown: (shown: number, total: number) =>
		plural(total, {
			one: (n) => `${number(shown)} of ${n} workflow shown`,
			other: (n) => `${number(shown)} of ${n} workflows shown`,
		}),
	dependencies: (count: number) =>
		plural(count, {
			one: (n) => `${n} unique dependency`,
			other: (n) => `${n} unique dependencies`,
		}),
	dependenciesAtLeast: (count: number) =>
		plural(count, {
			one: (n) => `at least ${n} unique dependency`,
			other: (n) => `at least ${n} unique dependencies`,
		}),
	notAnalyzed: (count: number) =>
		plural(count, {
			one: (n) => `${n} item not analyzed`,
			other: (n) => `${n} items not analyzed`,
		}),

	/* Partial result warning. */
	/** Without truncation: everything missing is known. */
	couldNotAnalyze: (count: number) =>
		plural(count, {
			one: (n) =>
				`${n} item could not be analyzed. If it has a node, it is marked in the graph and in the list.`,
			other: (n) =>
				`${n} items could not be analyzed. Those that have a node are marked in the graph and in the list.`,
		}),
	notAnalyzedAndMore: (count: number) =>
		plural(count, {
			one: (n) => `${n} item was not analyzed and others may be missing.`,
			other: (n) => `${n} items were not analyzed and others may be missing.`,
		}),
	referencesMayBeMissing: "Some references may be missing.",
	newAnalysisAfter: (time: string) => `You can run a new analysis after ${time}.`,
	/* Bounds that are never the cause of a node. */
	nodeLimit: "Maximum number of nodes reached",
	edgeLimit: "Maximum number of links reached",
	entrypointLimit: "Maximum number of workflows reached",
	otherLimit: "Another analysis limit reached",
	limitationNodes: (limitation: string, nodes: string) => `${limitation}: ${nodes}`,
	leftOut: (count: number) =>
		plural(count, {
			one: (n) => `Left out, with no node: ${n} item`,
			other: (n) => `Left out, with no node: ${n} items`,
		}),
	/** `count` is a lower bound. */
	leftOutAtLeast: (count: number) =>
		plural(count, {
			one: (n) => `Left out, with no node: at least ${n} item`,
			other: (n) => `Left out, with no node: at least ${n} items`,
		}),

	/* List of workflows and dependencies. */
	listTitle: "Workflows",
	directDependencies: (count: number) =>
		plural(count, {
			one: (n) => `${n} direct dependency`,
			other: (n) => `${n} direct dependencies`,
		}),
	/** Of a workflow some of whose dependencies are omitted. */
	directDependenciesShown: (count: number) =>
		plural(count, {
			one: (n) => `${n} direct dependency shown`,
			other: (n) => `${n} direct dependencies shown`,
		}),
	entryPoint: "Entry point",
	types,
	origins,
	statuses,
	cycleAbove: "Cycle: already shown above",
	dependenciesShownAbove: "Dependencies already shown above",
	unlinkedTitle: "Dependencies without a displayed link",

	/* Detail of a node. */
	nodeDetails: "Node details",
	nodeDetailsOf: (name: string) => `Node details: ${name}`,
	requestedVersion: (ref: string) => `Requested version: ${ref}`,
	analyzedSentence: "Analyzed.",
	imageSentence: "Content not analyzed: container image.",
	notAnalyzedSentence: (cause: string) => `Not analyzed: ${cause}.`,
	causes,
	partOfCycle: "Part of a cycle",
	calledBy: "Called by:",
	calls: "Calls:",
	noRelation: "none",
	noneShown: "none shown",
	unknownRelation: "unknown",
	omittedSentence: "Some dependencies of this node are omitted: an analysis limit was reached.",
	assumedLink: (name: string) => `${name} (assumed)`,
	missingLinks: "Some links may be missing.",
	openOnGithub: "Open on GitHub (new tab)",
	stateAnalyzed: "analyzed",
	stateOmitted: "analyzed, dependencies omitted",
	stateImage: "content not analyzed: container image",
	stateNotAnalyzed: (cause: string) => `not analyzed: ${cause}`,
	announceSelected: (name: string, state: string) => `${name} selected, ${state}.`,

	/* Search and filters. */
	searchToggle: "Search and filter",
	searchArrowsHelp: "Use the up and down arrow keys to move through the results.",
	searchLabel: "Search for a node",
	searchHelp: "Name, repository, path or version.",
	typeFilter: "Node type",
	allTypes: "All types",
	limitedOnly: "Only nodes with a limitation",
	clearSearch: "Clear the search",
	searchResults: "Search results",
	searchCount: (count: number) =>
		plural(count, { one: (n) => `${n} node found`, other: (n) => `${n} nodes found` }),
	noSearchResult: "No matching node.",

	/* Tabs and graph. */
	tabGraph: "Graph",
	tabGraphReady: "Graph · ready",
	tabList: "List",
	showList: "Show the list",
	showInList: "Show in list",
	graphName: (repo: string, workflows: string, dependencies: string) =>
		`Dependency graph of ${repo}: ${workflows}, ${dependencies}. The List view has the same content.`,
	workflowType: "Workflow",
	reusableShort: "reusable",
	nodeName: (type: string, name: string) => `${type} ${name}`,
	nodeVersion: (ref: string) => `version ${ref}`,
	nodeEntryPoint: "entry point",
	calledByNodes: (count: number) =>
		plural(count, { one: (n) => `called by ${n} node`, other: (n) => `called by ${n} nodes` }),
	cycleSelf: "Cycle: calls itself",
	zoomIn: "Zoom in",
	zoomOut: "Zoom out",
	fit: "Fit",
	moveLeft: "Move left",
	moveUp: "Move up",
	moveDown: "Move down",
	moveRight: "Move right",
	touchHelp:
		"One finger scrolls the page. Two fingers move and zoom the graph; the buttons do the same.",
	legend:
		"Legend: solid line = calls (reusable workflow) · dashed line = uses (action) · thick outline = entry point · dashed outline and “!” triangle = not analyzed · “…” circle = dependencies omitted · dotted outline = container image.",
	noSelection: "Select a node (click or Enter) to see its details.",

	/* Layout in progress. */
	preparingGraph: "Preparing the graph…",
	nodeCount: (count: number) =>
		plural(count, { one: (n) => `${n} node`, other: (n) => `${n} nodes` }),
	linkCount: (count: number) =>
		plural(count, { one: (n) => `${n} link`, other: (n) => `${n} links` }),
	layoutVolume: (nodes: string, links: string) => `${nodes} and ${links} to place.`,
	slowLayout: "This is taking longer than expected. The list is already complete.",
	graphFailed: "The graph could not be drawn. The list is complete.",
	announcePreparing: "Preparing the graph. The list is available.",
	announceStillPreparing: "Still preparing the graph. The list is available.",
	announceGraphReady: "Graph ready.",

	thirdPartyNotices: "Third-party notices (new tab)",

	announceStart: (repo: string) => `Analyzing ${repo}.`,
	announceComplete: (counts: string[], partial: boolean) =>
		`Analysis complete: ${counts.join(", ")}.${partial ? " Partial result." : ""}`,
	announceFailed: (title: string) => `Analysis failed: ${title}.`,

	/* Page of a snapshot. */
	snapshotTitle: "Snapshot",
	snapshotMessage: (date: string, time: string, expiry: string) =>
		`Analyzed on ${date} at ${time}. This result is frozen: the repository may have changed since. Anyone with this link can view it. Available until ${expiry}.`,
	analyzeNow: "Analyze this repository now",
	removalContact: (email: string) => `Request removal: ${email}`,
	removalSubject: "Snapshot removal request",
	snapshotDocumentTitle: (repo: string) => `${repo}, snapshot`,
	snapshotPartialDocumentTitle: (repo: string) => `${repo}, partial snapshot`,
	snapshotLoadingTitle: "Loading snapshot",
	snapshotLoadingMessage: "Checking the snapshot… This may take up to 30 seconds.",
	snapshotNoScript: "JavaScript is required to display a snapshot.",
	snapshotErrors,
	announceSnapshot: (counts: string[], partial: boolean) =>
		`Snapshot displayed: ${counts.join(", ")}.${partial ? " Partial result." : ""}`,

	/* Sharing a result. */
	shareToggle: "Share",
	shareConditions: (days: number) =>
		`Anyone with the link will be able to view this result, without an account, for ${days} days and as long as the repositories read remain public. You will not be able to delete it.`,
	sharePartial: "The link will show this partial result as it is.",
	shareCreate: "Create link",
	shareCreating: "Creating link…",
	shareFieldLabel: "Share link",
	shareCopy: "Copy link",
	shareCopied: "Link copied.",
	shareCopyFailed: "Could not copy. The link is selected: copy it manually.",
	shareReminder: (expiry: string) =>
		`Anyone with this link can view it. Available until ${expiry}, as long as the repositories read remain public.`,
	shareOpen: "Open snapshot (new tab)",
	shareErrors,
	announceSharing: "Creating the link.",
	announceShared: "Link ready.",
};

export type Messages = typeof en;
