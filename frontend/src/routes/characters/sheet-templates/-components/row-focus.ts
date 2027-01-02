export function scrollRowIntoView(row: Element) {
	const { top, bottom } = row.getBoundingClientRect();
	// A row's scroll margin is what the sticky header covers.
	const covered = Number.parseFloat(getComputedStyle(row).scrollMarginTop) || 0;
	if (top < covered || bottom > window.innerHeight) {
		row.scrollIntoView?.({ block: "nearest" });
	}
}

/**
 * After a row is removed: the ⋮ (after a tap) or else the × of the row now at
 * `index` (or the last one), else the add button. `rows` is the repeater's row
 * wrapper, whose children are the row elements.
 */
export function focusAfterRemove(repeater: Element, rows: Element, index: number) {
	const row = rows.children[Math.min(index, rows.children.length - 1)];
	const remove =
		row?.querySelector<HTMLElement>(":scope > [data-row-menu]:not([hidden])") ??
		row?.querySelector<HTMLElement>(
			':scope > [data-row-controls] > [data-row-action="remove"]',
		);
	const add = [...repeater.querySelectorAll<HTMLElement>("[data-row-add]")].find(
		(button) => button.closest("[data-repeater]") === repeater,
	);
	const target = remove ?? add;
	target?.focus({ preventScroll: true });
	const around = remove ? row : add;
	if (around) scrollRowIntoView(around);
}
