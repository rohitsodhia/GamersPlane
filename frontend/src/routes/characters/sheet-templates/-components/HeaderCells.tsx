import type { ReactNode } from "react";
import type { SheetElement } from "./types";

/** The header cells of a `grid` or `repeater`; `col` pins one to a track. */
export function HeaderCells({
	cells,
	ids,
	cellClassName,
	renderCell,
}: {
	cells: SheetElement[];
	/** DOM ids, by index, for row cells to be `aria-labelledby`. */
	ids: string[];
	cellClassName?: string;
	renderCell: (cell: SheetElement, index: number) => ReactNode;
}) {
	return cells.map((cell, i) => (
		<div
			key={cell?.id || `h${i}`}
			id={ids[i]}
			className={cellClassName}
			style={typeof cell?.col === "number" ? { gridColumn: cell.col } : undefined}
		>
			{renderCell(cell, i)}
		</div>
	));
}
