/**
 * Which header names each cell of a row: an array aligned to the cells, holding
 * a header index or `undefined`. A header with `col` names the cell in that
 * column (cells take one column each). The others go in order to the next cell
 * that `takesHeader`, continuing from the column after the previous header.
 */
export function matchHeaderCells(
	headerCols: readonly unknown[],
	cellCount: number,
	takesHeader: (cell: number) => boolean,
): (number | undefined)[] {
	const matched: (number | undefined)[] = Array.from({ length: cellCount });
	const isPinned = (col: unknown): col is number =>
		Number.isInteger(col) && (col as number) > 0;
	const pinned = new Set(headerCols.filter(isPinned).map((col) => col - 1));
	let next = 0;
	headerCols.forEach((col, header) => {
		let cell: number;
		if (isPinned(col)) {
			cell = col - 1;
		} else {
			cell = next;
			while (cell < cellCount && (pinned.has(cell) || !takesHeader(cell))) cell++;
		}
		if (cell < cellCount) matched[cell] = header;
		next = cell + 1;
	});
	return matched;
}
