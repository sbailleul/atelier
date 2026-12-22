import type { KeyboardEvent } from "react";

import { VIEWS, type View } from "../analysis/visit-store.ts";

export const tabId = (view: View) => `tab-${view}`;
export const panelId = (view: View) => `panel-${view}`;

type ViewTabsProps = {
	view: View;
	labels: Record<View, string>;
	onChange: (view: View) => void;
};

/** Automatic activation: arrows, Home and End move to a tab and show it. */
export function ViewTabs({ view, labels, onChange }: ViewTabsProps) {
	function onKeyDown(event: KeyboardEvent) {
		const current = VIEWS.indexOf(view);
		const last = VIEWS.length - 1;
		const next = {
			ArrowLeft: current === 0 ? last : current - 1,
			ArrowRight: current === last ? 0 : current + 1,
			Home: 0,
			End: last,
		}[event.key];
		if (next === undefined) return;
		event.preventDefault();
		const target = VIEWS[next]!;
		onChange(target);
		document.getElementById(tabId(target))?.focus();
	}

	return (
		<div role="tablist" onKeyDown={onKeyDown} className="flex border-b border-border">
			{VIEWS.map((option) => (
				<button
					key={option}
					id={tabId(option)}
					type="button"
					role="tab"
					aria-selected={option === view}
					aria-controls={panelId(option)}
					tabIndex={option === view ? 0 : -1}
					onClick={() => onChange(option)}
					className="min-h-12 min-w-0 flex-1 rounded-t-md border-b-3 border-transparent px-4 text-muted-foreground hover:bg-muted hover:text-foreground aria-selected:border-primary aria-selected:font-bold aria-selected:text-foreground motion-safe:transition-colors motion-safe:duration-150 motion-safe:ease-out"
				>
					{labels[option]}
				</button>
			))}
		</div>
	);
}
