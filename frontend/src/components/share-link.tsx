import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from "react";

import {
	type CreateLink,
	SHARE_BROWSER_TIMEOUT_MS,
	SHARE_DAYS,
	type ShareResult,
	type ShareFailureKind,
	shareFailureKind,
	snapshotAddress,
} from "../analysis/share.ts";
import { useAnnounce } from "../i18n/announcer.tsx";
import { useI18n } from "../i18n/context.tsx";
import { formatDate, formatRetryTime } from "../i18n/format.ts";
import { Alert, BUTTON, Chevron, LINK, type Tone, ToneIcon } from "./ui.tsx";

/** What the panel shows. The link is the only thing that lives from one state to the next. */
export type Phase =
	| { kind: "idle" }
	| { kind: "creating" }
	| { kind: "ready"; url: string; expiresAt: string }
	| { kind: "failed"; failure: ShareFailureKind; retryAfter?: number; receivedAt: number };

export type CopyState = "none" | "copied" | "failed";

const TONES: Record<ShareFailureKind, Tone> = {
	error: "error",
	limited: "limit",
	stale: "information",
	full: "limit",
};

type ToggleProps = { open: boolean; controls: string; onToggle: () => void };

/** The button that unfolds the panel, with the chevron of the search. Folded by default. */
export function ShareToggle({ open, controls, onToggle }: ToggleProps) {
	const { t } = useI18n();
	return (
		<button
			type="button"
			aria-expanded={open}
			aria-controls={controls}
			onClick={onToggle}
			className="inline-flex min-h-12 items-center gap-3 rounded-md border border-input bg-card px-3 font-semibold"
		>
			<Chevron />
			<span>{t.shareToggle}</span>
		</button>
	);
}

type ViewProps = {
	id: string;
	/** Folded: the panel stays mounted, so that nothing is lost. */
	hidden: boolean;
	partial: boolean;
	phase: Phase;
	copy: CopyState;
	actionRef?: Ref<HTMLButtonElement>;
	copyRef?: Ref<HTMLButtonElement>;
	inputRef?: Ref<HTMLInputElement>;
	onCreate?: () => void;
	onCopy?: () => void;
	onRerun?: () => void;
};

/** Holds a date once a link exists or a limit is told: only rendered in the browser. */
export function ShareLinkView(props: ViewProps) {
	const { id, hidden, phase, copy } = props;
	const { locale, t } = useI18n();
	const field = useId();
	const reminder = useId();
	return (
		<div
			id={id}
			hidden={hidden}
			className="space-y-2 rounded-lg border border-border bg-card p-3"
			data-share-state={phase.kind}
		>
			{phase.kind === "ready" ? (
				<>
					<div className="space-y-1">
						<label htmlFor={field} className="block font-semibold">
							{t.shareFieldLabel}
						</label>
						<input
							ref={props.inputRef}
							id={field}
							type="text"
							readOnly
							value={phase.url}
							aria-describedby={reminder}
							onFocus={(event) => event.currentTarget.select()}
							className="min-h-12 w-full rounded-md border border-input bg-card px-3 text-base"
						/>
					</div>
					<button ref={props.copyRef} type="button" onClick={props.onCopy} className={BUTTON}>
						{t.shareCopy}
					</button>
					{copy === "copied" ? (
						// The tick is the shape, the sentence the state: the colour never carries it alone.
						<p className="flex items-center gap-2 font-semibold text-success">
							<ToneIcon tone="success" className="" />
							<span>{t.shareCopied}</span>
						</p>
					) : null}
					{copy === "failed" ? <Alert tone="error" title={t.shareCopyFailed} /> : null}
					<p id={reminder}>{t.shareReminder(formatDate(locale, new Date(phase.expiresAt)))}</p>
					<p>
						<a href={phase.url} target="_blank" rel="noreferrer" className={LINK}>
							{t.shareOpen}
						</a>
					</p>
				</>
			) : (
				<Unfinished {...props} />
			)}
		</div>
	);
}

/**
 * Before a link exists. The slots keep their place from one state to the next, so that the button
 * stays the same element and keeps the focus through a failure.
 */
function Unfinished({ partial, phase, actionRef, onCreate, onRerun }: ViewProps) {
	const { locale, t } = useI18n();
	const failed = phase.kind === "failed" ? phase : undefined;
	const stale = failed?.failure === "stale";
	const creating = phase.kind === "creating";
	let alert: ReactNode = null;
	let label = creating ? t.shareCreating : t.shareCreate;
	if (failed) {
		const text = t.shareErrors[failed.failure];
		const time =
			failed.retryAfter === undefined
				? undefined
				: formatRetryTime(locale, failed.receivedAt, failed.retryAfter);
		alert = (
			<Alert tone={TONES[failed.failure]} title={text.title}>
				<p>{text.message({ time })}</p>
			</Alert>
		);
		label = text.action;
	}
	return (
		<>
			{stale ? null : (
				<p>
					{t.shareConditions(SHARE_DAYS)}
					{partial ? ` ${t.sharePartial}` : null}
				</p>
			)}
			{alert}
			{/* Not `disabled`: the focus stays on it while the link is created. */}
			<button
				ref={actionRef}
				type="button"
				aria-disabled={creating}
				onClick={stale ? onRerun : onCreate}
				className={`${BUTTON} aria-disabled:cursor-progress aria-disabled:opacity-80`}
			>
				{label}
			</button>
		</>
	);
}

type ShareLinkProps = {
	id: string;
	hidden: boolean;
	/** `analysisId` of the result. */
	analysisId: string;
	partial: boolean;
	create: CreateLink;
	/** A new analysis of the same repository: replaces the result. */
	onRerun: () => void;
};

/** Creates the link of a result and hands it over. Its state is local: leaving the page drops it. */
export function ShareLink(props: ShareLinkProps) {
	const { id, hidden, analysisId, partial, create, onRerun } = props;
	const i18n = useI18n();
	const announce = useAnnounce();
	const [phase, setPhase] = useState<Phase>({ kind: "idle" });
	const [copy, setCopy] = useState<CopyState>("none");
	const action = useRef<HTMLButtonElement>(null);
	const copyButton = useRef<HTMLButtonElement>(null);
	const input = useRef<HTMLInputElement>(null);
	/** One call at a time, also between two activations of the same event loop turn. */
	const pending = useRef<AbortController>(undefined);
	/** The focus was on "Create" when the link arrived: it goes to "Copy". */
	const focusCopy = useRef(false);
	const copies = useRef(0);

	// Read through a ref: what is announced after a call is in the language of that moment.
	const current = useRef(i18n);
	useEffect(() => {
		current.current = i18n;
	}, [i18n]);

	useEffect(() => {
		if (phase.kind !== "ready" || !focusCopy.current) return;
		focusCopy.current = false;
		copyButton.current?.focus();
	}, [phase]);

	useEffect(() => () => pending.current?.abort(), []);

	async function createLink() {
		if (pending.current) return;
		const controller = new AbortController();
		pending.current = controller;
		const hadFocus = document.activeElement === action.current;
		setPhase({ kind: "creating" });
		announce(current.current.t.announceSharing);
		const signal = AbortSignal.any([
			controller.signal,
			AbortSignal.timeout(SHARE_BROWSER_TIMEOUT_MS),
		]);
		const result = await create(analysisId, signal).catch((): ShareResult => ({
			ok: false,
			failure: {},
		}));
		if (controller.signal.aborted) return;
		pending.current = undefined;
		const { locale, t } = current.current;
		if (result.ok) {
			const { id: snapshot, expiresAt } = result.reference;
			focusCopy.current = hadFocus;
			setCopy("none");
			setPhase({
				kind: "ready",
				url: snapshotAddress(window.location.origin, snapshot),
				expiresAt,
			});
			announce(t.announceShared);
			return;
		}
		const { failure } = result;
		const kind = shareFailureKind(failure);
		const receivedAt = Date.now();
		setPhase({ kind: "failed", failure: kind, retryAfter: failure.retryAfter, receivedAt });
		const text = t.shareErrors[kind];
		const time =
			failure.retryAfter === undefined
				? undefined
				: formatRetryTime(locale, receivedAt, failure.retryAfter);
		announce(`${text.title}. ${text.message({ time })}`);
	}

	/** The same sentence twice in a row is heard again: a no-break space makes it a new text. */
	function announceCopy(text: string) {
		copies.current += 1;
		announce(copies.current % 2 === 0 ? `${text} ` : text);
	}

	async function copyLink() {
		if (phase.kind !== "ready") return;
		const { t } = current.current;
		try {
			// A missing or refused clipboard is the same failure.
			await navigator.clipboard.writeText(phase.url);
		} catch {
			setCopy("failed");
			// Selected by hand, and the focus is already there when the field is.
			input.current?.focus();
			input.current?.select();
			announceCopy(t.shareCopyFailed);
			return;
		}
		setCopy("copied");
		announceCopy(t.shareCopied);
	}

	return (
		<ShareLinkView
			id={id}
			hidden={hidden}
			partial={partial}
			phase={phase}
			copy={copy}
			actionRef={action}
			copyRef={copyButton}
			inputRef={input}
			onCreate={() => void createLink()}
			onCopy={() => void copyLink()}
			onRerun={onRerun}
		/>
	);
}

type SectionProps = {
	/** "Analyze another repository". */
	homeLink: ReactNode;
	/** Absent: no sharing, and nothing in its place. */
	share?: { analysisId: string; partial: boolean; create: CreateLink; onRerun: () => void };
};

/**
 * The line of "Analyze another repository", with the share button after it, and its panel just
 * below. Folded by default; folding keeps the link and the state. Outside the tabs: changing view
 * or language keeps it.
 */
export function ShareSection({ homeLink, share }: SectionProps) {
	const [open, setOpen] = useState(false);
	const panel = useId();
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				<p>{homeLink}</p>
				{share ? (
					<ShareToggle open={open} controls={panel} onToggle={() => setOpen(!open)} />
				) : null}
			</div>
			{share ? (
				// A new analysis is another result: its link starts again.
				<ShareLink key={share.analysisId} id={panel} hidden={!open} {...share} />
			) : null}
		</div>
	);
}
