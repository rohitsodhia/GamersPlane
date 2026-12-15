export type PaneSide = "start" | "end";

/**
 * Which side the edit pane docks on. Text runs left to right, so a block's
 * start is where most of its text is: a block starting in the right half gets
 * a left pane (it can't cover the block), and every other block gets the
 * right pane, which leaves its start visible.
 */
export function paneSideFor(rect: { left: number }, viewportWidth: number): PaneSide {
	return rect.left >= viewportWidth / 2 ? "start" : "end";
}
