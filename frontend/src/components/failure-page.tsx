import type { ReactNode, Ref } from "react";

import type { AnalysisFailure } from "../analysis/contract.ts";
import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";
import type { ErrorKind, Retry } from "../i18n/errors.ts";
import { formatRetryTime } from "../i18n/format.ts";
import { RepositoryForm, type RepositoryFormProps } from "./repository-form.tsx";
import { Sky } from "./sky.tsx";
import { Alert, Heading, Screen, type Tone, Untranslated } from "./ui.tsx";

const TONES: Record<ErrorKind, Tone> = {
	invalid_address: "error",
	repository_not_found: "error",
	provider_access_denied: "error",
	no_workflows: "information",
	rate_limited: "limit",
	provider_quota_exhausted: "limit",
	busy: "warning",
	analysis_timeout: "warning",
	provider_error: "error",
	invalid_request: "error",
	internal_error: "error",
	no_response: "error",
};

/** Codes of the back that have a screen of their own; any other one is an internal error. */
const CODES = new Set<string>([
	"repository_not_found",
	"provider_access_denied",
	"no_workflows",
	"rate_limited",
	"provider_quota_exhausted",
	"busy",
	"analysis_timeout",
	"provider_error",
	"invalid_request",
	"internal_error",
]);

export function errorKind({ status, code }: AnalysisFailure): ErrorKind {
	if (status === undefined) return "no_response";
	return code !== undefined && CODES.has(code) ? (code as ErrorKind) : "internal_error";
}

type FailurePageProps = Pick<RepositoryFormProps, "initialUrl" | "onSubmit"> & {
	kind: ErrorKind;
	repo?: string;
	/** With `receivedAt`, dates the moment to try again. Only known in the browser. */
	retryAfter?: number;
	receivedAt?: number;
	onReload?: () => void;
	/** Replaces the field when there is nothing to send again: no workflows. */
	anotherRepository?: ReactNode;
	headingRef?: Ref<HTMLHeadingElement>;
};

export function FailurePage(props: FailurePageProps) {
	const { kind, repo = "", retryAfter, receivedAt } = props;
	const { locale, t } = useI18n();
	const text = t.errors[kind];
	const retry: Retry = {
		seconds: retryAfter,
		time:
			retryAfter !== undefined && receivedAt !== undefined
				? formatRetryTime(locale, receivedAt, retryAfter)
				: undefined,
	};
	return (
		<Screen>
			<title>{documentTitle(text.title)}</title>
			<Sky />
			<Heading ref={props.headingRef}>{text.title}</Heading>
			<Alert tone={TONES[kind]} title={<Untranslated sentence={text.heading} name={repo} />}>
				<p>{text.message(retry)}</p>
			</Alert>
			{kind === "no_workflows" ? (
				<p>{props.anotherRepository}</p>
			) : (
				<RepositoryForm
					initialUrl={props.initialUrl}
					onSubmit={props.onSubmit}
					label={text.action}
					onAction={kind === "invalid_request" ? props.onReload : undefined}
				/>
			)}
		</Screen>
	);
}
