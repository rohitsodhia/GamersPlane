import type { SheetElement } from "./types";

/** A `collapsible` goes under its table row's cells rather than in a column. */
export const takesColumn = (cell: SheetElement | undefined) =>
	cell?.type !== "collapsible";

/**
 * Repeater template node types that an unpinned `header` cell can name. Anything
 * else (an add / remove `button`, a `collapsible-toggle`, a `collapsible`) uses
 * up none.
 */
const HEADERABLE_TYPES: ReadonlySet<string> = new Set([
	"group",
	"input",
	"textarea",
	"select",
	"checkbox",
	"text",
]);

export const takesHeader = (cell: SheetElement | undefined) =>
	cell != null && HEADERABLE_TYPES.has(cell.type);

/**
 * Which header names each cell of a row: an array aligned to the cells, holding
 * a header index or `undefined`. A header with `col` names the cell in that
 * column (each cell that `takesColumn` has one). The others go in order to the
 * next cell that `takesHeader`, continuing from the column after the previous
 * header.
 */
export function matchHeaderCells(
	headerCols: readonly unknown[],
	cells: readonly (SheetElement | undefined)[],
	takesHeader: (cell: SheetElement | undefined) => boolean,
): (number | undefined)[] {
	const matched: (number | undefined)[] = Array.from({ length: cells.length });
	const columns = cells.flatMap((cell, i) => (takesColumn(cell) ? [i] : []));
	const isPinned = (col: unknown): col is number =>
		Number.isInteger(col) && (col as number) > 0;
	const pinned = new Set(headerCols.filter(isPinned).map((col) => col - 1));
	let next = 0;
	headerCols.forEach((col, header) => {
		let column: number;
		if (isPinned(col)) {
			column = col - 1;
		} else {
			column = next;
			while (
				column < columns.length &&
				(pinned.has(column) || !takesHeader(cells[columns[column]]))
			) {
				column++;
			}
		}
		if (column < columns.length) matched[columns[column]] = header;
		next = column + 1;
	});
	return matched;
}
