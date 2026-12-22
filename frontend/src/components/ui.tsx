/** Shared pieces of the screens, after the components of the design hand-off. */
import type { ReactNode, Ref } from "react";

/** 720 px of content, centered. */
export const CONTAINER = "mx-auto w-full max-w-188 px-4";

/** 1200 px of content, for the graph. */
export const WIDE_CONTAINER = "mx-auto w-full max-w-308 px-4";

/** Colour changes ease out in 150 ms, and not at all when the visitor asks for less motion. */
const EASE = "motion-safe:transition-colors motion-safe:duration-150 motion-safe:ease-out";

export const BUTTON = `min-h-12 w-full rounded-md bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover sm:w-auto ${EASE}`;

/** A link that is the main action of its screen. */
export const BUTTON_LINK = `${BUTTON} inline-flex items-center justify-center`;

export const SECONDARY_BUTTON = `min-h-12 w-full rounded-md border border-input px-6 font-semibold hover:bg-muted sm:w-auto ${EASE}`;

/** A link with the look of a secondary button. */
export const SECONDARY_BUTTON_LINK = `${SECONDARY_BUTTON} inline-flex items-center justify-center`;

/** A text field or a select: the edge is `input` (3:1), never the decorative `border`. */
export const FIELD = `min-h-12 rounded-md border border-input bg-card px-3 text-foreground placeholder:text-muted-foreground ${EASE}`;

/** A text action: 44 px high, the target size of the identity. */
export const LINK = `inline-flex min-h-11 items-center text-primary underline underline-offset-4 ${EASE}`;

/** The mark of what unfolds: it turns with the `aria-expanded` of its button. */
export function Chevron() {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 12 12"
			className="size-3 shrink-0 fill-current in-aria-expanded:rotate-90"
		>
			<path d="M3 1l6 5-6 5z" />
		</svg>
	);
}

export function Screen({ children }: { children: ReactNode }) {
	return <main className={`${CONTAINER} space-y-6 py-8`}>{children}</main>;
}

/** The `h1` of a state; it receives the focus after an answer. */
export function Heading({ children, ref }: { children: ReactNode; ref?: Ref<HTMLHeadingElement> }) {
	return (
		<h1 ref={ref} tabIndex={-1} className="text-2xl font-bold wrap-anywhere sm:text-3xl">
			{children}
		</h1>
	);
}

export type Tone = "success" | "warning" | "error" | "limit" | "information";

const TONES: Record<Tone, string> = {
	success: "border-success bg-success-subtle",
	warning: "border-warning bg-warning-subtle",
	error: "border-destructive bg-destructive-subtle",
	limit: "border-limit bg-limit-subtle",
	information: "border-border bg-muted",
};

const TITLES: Record<Tone, string> = {
	success: "text-success",
	warning: "text-warning",
	error: "text-destructive",
	limit: "text-limit",
	information: "",
};

/** One shape per state, so that the colour never carries it alone. */
const SHAPES: Record<Tone, ReactNode> = {
	success: (
		<>
			<circle cx="10" cy="10" r="8" />
			<path d="M6 10.5l3 3 5-6" />
		</>
	),
	warning: (
		<>
			<path d="M10 2.5l8 14H2z" />
			<path d="M10 8v4M10 14.2v.1" />
		</>
	),
	error: (
		<>
			<circle cx="10" cy="10" r="8" />
			<path d="M7 7l6 6M13 7l-6 6" />
		</>
	),
	limit: <path d="M5 2.5h10M5 17.5h10M6 2.5v3l4 4.5-4 4.5v3M14 2.5v3l-4 4.5 4 4.5v3" />,
	information: (
		<>
			<circle cx="10" cy="10" r="8" />
			<path d="M10 9v5M10 6v.1" />
		</>
	),
};

/** Decorative: the title says the state in words. */
export function ToneIcon({
	tone,
	className = "absolute top-4.5 left-4",
}: {
	tone: Tone;
	/** Where it sits: in the corner of an `Alert` unless said otherwise. */
	className?: string;
}) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 20 20"
			className={`${className} size-5 shrink-0 fill-none stroke-current stroke-2 ${TITLES[tone]}`}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			{SHAPES[tone]}
		</svg>
	);
}

export function Alert(props: { tone: Tone; title: ReactNode; children?: ReactNode }) {
	return (
		<div className={`relative space-y-2 rounded-lg border p-4 wrap-anywhere ${TONES[props.tone]}`}>
			<ToneIcon tone={props.tone} />
			<h2 className={`pl-8 font-semibold ${TITLES[props.tone]}`}>{props.title}</h2>
			{props.children}
		</div>
	);
}

/**
 * Writes a sentence around a name taken from a repository, marked so that no tool translates it.
 * `sentence` is the message itself: the place of the name is found without searching for its text.
 */
export function Untranslated(props: { sentence: (name: string) => string; name: string }) {
	const [before, after] = props.sentence("\0").split("\0");
	if (after === undefined) return before;
	return (
		<>
			{before}
			<span translate="no">{props.name}</span>
			{after}
		</>
	);
}
