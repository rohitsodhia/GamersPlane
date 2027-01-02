// Virtual floating-ui references for a row's controls.

/**
 * The row's box cut down to what its scrolling ancestors show, so a table
 * scrolled sideways keeps its controls on screen.
 */
function visibleRect(row: Element) {
	// A `DOMRect` can't be spread: its values are getters on the prototype.
	let { left, right, top, bottom } = row.getBoundingClientRect();
	for (let el = row.parentElement; el; el = el.parentElement) {
		if (getComputedStyle(el).overflowX === "visible") continue;
		const clip = el.getBoundingClientRect();
		left = Math.max(left, clip.left);
		right = Math.min(right, clip.right);
	}
	return { left, right: Math.max(right, left), top, bottom };
}

const toRect = ({ left, right, top, bottom }: ReturnType<typeof visibleRect>) => ({
	x: left,
	y: top,
	left,
	right,
	top,
	bottom,
	width: right - left,
	height: bottom - top,
});

export function visibleBox(row: Element) {
	return {
		contextElement: row,
		getBoundingClientRect: () => toRect(visibleRect(row)),
	};
}

const CONTROLS = 'input, select, textarea, button, a, [role="checkbox"]';
const MIN_LINE = 36;
const MAX_LINE = 44;

/**
 * The visible box, narrowed vertically to the line of the row's first control,
 * no shorter or taller than a finger wants.
 */
export function firstLine(row: Element) {
	return {
		contextElement: row,
		getBoundingClientRect() {
			const box = visibleRect(row);
			const control = [...row.querySelectorAll(CONTROLS)]
				.filter((el) => !el.closest("[data-row-controls], [data-row-menu]"))
				.map((el) => el.getBoundingClientRect())
				// Skips the 1px controls that back a custom widget.
				.find((rect) => rect.height > 8);
			const line = control ?? {
				top: box.top,
				height: Math.min(box.bottom - box.top, MIN_LINE),
			};
			const height = Math.min(Math.max(line.height, MIN_LINE), MAX_LINE);
			const top = line.top + Math.min(line.height, MAX_LINE) / 2 - height / 2;
			return toRect({ ...box, top, bottom: top + height });
		},
	};
}
