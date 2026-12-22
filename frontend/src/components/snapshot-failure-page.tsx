import { Link } from "@tanstack/react-router";
import type { Ref } from "react";

import type { FailureKind } from "../analysis/snapshot.ts";
import { useI18n } from "../i18n/context.tsx";
import { documentTitle } from "../i18n/document-title.ts";
import { formatRetryTime } from "../i18n/format.ts";
import { Sky } from "./sky.tsx";
import { Alert, BUTTON, BUTTON_LINK, Heading, Screen, type Tone } from "./ui.tsx";

const TONES: Record<FailureKind, Tone> = {
	not_found: "error",
	unavailable: "warning",
	limited: "limit",
	failed: "error",
};

type SnapshotFailurePageProps = {
	kind: FailureKind;
	/** With `receivedAt`, dates the moment to try again. Only known in the browser. */
	retryAfter?: number;
	receivedAt?: number;
	/** Reads the snapshot again at the same address. */
	onRetry?: () => void;
	headingRef?: Ref<HTMLHeadingElement>;
};

/**
 * A snapshot that is not displayed. Nothing of the repository is named: a link that no longer
 * leads anywhere says the same whatever the reason.
 */
export function SnapshotFailurePage(props: SnapshotFailurePageProps) {
	const { kind, retryAfter, receivedAt, onRetry } = props;
	const { locale, t } = useI18n();
	const text = t.snapshotErrors[kind];
	const time =
		retryAfter !== undefined && receivedAt !== undefined
			? formatRetryTime(locale, receivedAt, retryAfter)
			: undefined;
	return (
		<Screen>
			<title>{documentTitle(text.title)}</title>
			<Sky />
			<Heading ref={props.headingRef}>{text.title}</Heading>
			<Alert tone={TONES[kind]} title={text.heading}>
				<p>{text.message({ time, seconds: retryAfter })}</p>
			</Alert>
			<p>
				{kind === "not_found" ? (
					<Link to="/" className={BUTTON_LINK}>
						{text.action}
					</Link>
				) : (
					// Active before the time given: the visitor decides, nothing runs by itself.
					<button type="button" onClick={onRetry} className={BUTTON}>
						{text.action}
					</button>
				)}
			</p>
		</Screen>
	);
}
