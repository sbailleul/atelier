/** Shape of the error screens, shared by both dictionaries. */
export type ErrorKind =
	| "invalid_address"
	| "repository_not_found"
	| "provider_access_denied"
	| "no_workflows"
	| "rate_limited"
	| "provider_quota_exhausted"
	| "busy"
	| "analysis_timeout"
	| "provider_error"
	| "invalid_request"
	| "internal_error"
	| "no_response";

/** When to try again, when the back said so (`retryAfter`). */
export type Retry = { time?: string; seconds?: number };

export type ErrorText = {
	title: string;
	heading: (repo: string) => string;
	message: (retry: Retry) => string;
	action: string;
};

export type ErrorTexts = Record<ErrorKind, ErrorText>;
