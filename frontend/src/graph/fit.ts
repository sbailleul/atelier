/** Framing of "Fit" and of the first display, computed by us (hand-off, « Cadrage de Ajuster »). */
export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 2;
/** Zoom under which a node only shows its name, and the lowest one "Fit" goes to. */
export const READABLE_ZOOM = 0.6;
const MARGIN = 16;

export type Box = { x: number; y: number; width: number; height: number; entrypoint: boolean };
export type Viewport = { x: number; y: number; zoom: number };
export type Size = { width: number; height: number };

export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/**
 * The whole graph, centered and never above 1, when it fits at `READABLE_ZOOM`. Otherwise that
 * zoom, with the highest entry point (then the leftmost) in the top-left corner.
 */
export function fitViewport(boxes: readonly Box[], pane: Size): Viewport {
	if (boxes.length === 0) return { x: 0, y: 0, zoom: 1 };
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	for (const box of boxes) {
		left = Math.min(left, box.x);
		top = Math.min(top, box.y);
		right = Math.max(right, box.x + box.width);
		bottom = Math.max(bottom, box.y + box.height);
	}
	const whole = Math.min(
		(pane.width - 2 * MARGIN) / (right - left),
		(pane.height - 2 * MARGIN) / (bottom - top),
		1,
	);
	if (whole >= READABLE_ZOOM) {
		return {
			x: (pane.width - (left + right) * whole) / 2,
			y: (pane.height - (top + bottom) * whole) / 2,
			zoom: whole,
		};
	}
	const entrypoints = boxes.filter((box) => box.entrypoint);
	const [anchor] = (entrypoints.length > 0 ? entrypoints : boxes).toSorted(
		(a, b) => a.y - b.y || a.x - b.x,
	);
	return {
		x: MARGIN - anchor!.x * READABLE_ZOOM,
		y: MARGIN - anchor!.y * READABLE_ZOOM,
		zoom: READABLE_ZOOM,
	};
}
