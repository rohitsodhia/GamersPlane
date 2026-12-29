import type { ReactNode } from "react";
import type { SheetElement } from "./types";

/** The header cells of a `grid` or `repeater`; `col` pins one to a track. */
export function HeaderCells({
	cells,
	ids,
	columns,
	cellClassName,
	renderCell,
}: {
	cells: SheetElement[];
	/** DOM ids, by index, for row cells to be `aria-labelledby`. */
	ids: string[];
	/** 1-based tracks, by index, for headers that don't simply run in order. */
	columns?: (number | undefined)[];
	cellClassName?: string;
	renderCell: (cell: SheetElement, index: number) => ReactNode;
}) {
	return cells.map((cell, i) => {
		const column =
			columns?.[i] ?? (typeof cell?.col === "number" ? cell.col : undefined);
		return (
			<div
				key={cell?.id || `h${i}`}
				id={ids[i]}
				className={cellClassName}
				style={column === undefined ? undefined : { gridColumn: column }}
			>
				{renderCell(cell, i)}
			</div>
		);
	});
}
