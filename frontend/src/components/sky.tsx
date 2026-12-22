/** Decorative sky of the state screens: a star above a ridge line. Never carries information. */

/** The four-branch star of the mark; `twinkle` is on only for what is loading, and only with motion. */
export function Star({ twinkle = false }: { twinkle?: boolean }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 20 20"
			className={`size-6 shrink-0 fill-star drop-shadow-[0_0_6px_var(--color-star-glow)] ${
				twinkle ? "motion-safe:animate-twinkle" : ""
			}`}
		>
			<path d="M10 0Q10.9 9.1 20 10Q10.9 10.9 10 20Q9.1 10.9 0 10Q9.1 9.1 10 0z" />
		</svg>
	);
}

/** A broken line, the silhouette of a mountain, 24 px high, faint: it is never behind any text. */
export function Ridge() {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 240 24"
			preserveAspectRatio="none"
			className="h-6 w-full fill-none stroke-snow/8 stroke-2"
		>
			<polyline
				vectorEffect="non-scaling-stroke"
				strokeLinejoin="round"
				points="0,23 28,11 46,18 78,3 108,16 138,8 170,20 202,6 240,23"
			/>
		</svg>
	);
}

/** Above the title of a state screen. */
export function Sky({ twinkle = false }: { twinkle?: boolean }) {
	return (
		<div aria-hidden="true" className="space-y-2">
			<Star twinkle={twinkle} />
			<Ridge />
		</div>
	);
}
