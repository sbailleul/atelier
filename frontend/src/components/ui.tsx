/** Shared pieces of the screens, after the components of the design hand-off. */
import type { ReactNode, Ref } from "react";

/** 720 px of content, centered. */
export const CONTAINER = "mx-auto w-full max-w-188 px-4";

/** 1200 px of content, for the graph. */
export const WIDE_CONTAINER = "mx-auto w-full max-w-308 px-4";

export const BUTTON =
	"min-h-12 w-full rounded-md bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary-hover sm:w-auto";

/** A link that is the main action of its screen. */
export const BUTTON_LINK = `${BUTTON} inline-flex items-center justify-center`;

export const SECONDARY_BUTTON =
	"min-h-12 w-full rounded-md border border-input px-6 font-semibold hover:bg-muted sm:w-auto";

/** A link with the look of a secondary button. */
export const SECONDARY_BUTTON_LINK = `${SECONDARY_BUTTON} inline-flex items-center justify-center`;

export const LINK = "inline-block py-1 text-primary underline underline-offset-4";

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

export type Tone = "error" | "warning" | "information";

const TONES: Record<Tone, string> = {
	error: "border-destructive bg-destructive-subtle",
	warning: "border-warning bg-warning-subtle",
	information: "border-border bg-muted",
};

const TITLES: Record<Tone, string> = {
	error: "text-destructive",
	warning: "text-warning",
	information: "",
};

export function Alert(props: { tone: Tone; title: ReactNode; children?: ReactNode }) {
	return (
		<div className={`space-y-2 rounded-lg border p-4 wrap-anywhere ${TONES[props.tone]}`}>
			<h2 className={`font-semibold ${TITLES[props.tone]}`}>{props.title}</h2>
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
