/**
 * The shape that marks a node without relying on the color (hand-off of the limitations): a "!"
 * triangle for what was not analyzed, a "…" circle for omitted dependencies. Decorative: the same
 * is always written next to it, or in the accessible name.
 */
import type { Mark } from "../analysis/node-facts.ts";

export function NodeBadge({ mark, className }: { mark: Mark; className: string }) {
	return (
		<svg aria-hidden="true" viewBox="0 0 20 20" data-mark={mark} className={className}>
			{mark === "missing" ? (
				<>
					<path d="M10 1l9.5 17.5H.5z" className="badge-body fill-warning" />
					<path
						d="M8.75 7h2.5v6h-2.5zM8.75 14.5h2.5V17h-2.5z"
						className="badge-sign fill-background"
					/>
				</>
			) : (
				<>
					<circle cx="10" cy="10" r="10" className="badge-body fill-warning" />
					<path
						d="M3.5 8.75H6v2.5H3.5zM8.75 8.75h2.5v2.5h-2.5zM14 8.75h2.5v2.5H14z"
						className="badge-sign fill-background"
					/>
				</>
			)}
		</svg>
	);
}
