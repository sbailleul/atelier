import type { UrlError } from "../analysis/repository.ts";
import type { ErrorTexts } from "./errors.ts";
import { pluralFor } from "./format.ts";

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
		title: "Repository not found",
		heading: (repo) => `Could not find ${repo}`,
		message: () => "Check the spelling. Private repositories are not supported.",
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

const fieldErrors: Record<UrlError, string> = {
	invalid_repository_url: "Error: enter a URL like https://github.com/owner/repo.",
	unsupported_host:
		"Error: only github.com repositories are supported. Enter a URL like https://github.com/owner/repo.",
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

	announceStart: (repo: string) => `Analyzing ${repo}.`,
	announceComplete: (counts: string[], partial: boolean) =>
		`Analysis complete: ${counts.join(", ")}.${partial ? " Partial result." : ""}`,
	announceFailed: (title: string) => `Analysis failed: ${title}.`,
};

export type Messages = typeof en;
