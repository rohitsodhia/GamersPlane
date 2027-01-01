import clsx from "clsx";
import { createContext } from "react";
import type { AutoColumn } from "./auto-columns";
import styles from "./char-sheet.module.css";
import { CONTROL_TYPES } from "./control-types";
import { matchHeaderCells, takesColumn } from "./header-match";
import { nodeList } from "./scope-keys";
import type { SheetElement } from "./types";

export type CellAlign = "center" | "start";

/** Set inside a table row, where the column track decides a control's width. */
export const InTableContext = createContext(false);

const isComputedText = (cell: SheetElement) =>
	cell.type === "text" && cell.formula != null;

function typeAlign(cell: SheetElement | undefined): CellAlign | undefined {
	switch (cell?.type) {
		case "input":
			return cell.value_type === "int" ? "center" : "start";
		case "textarea":
			return "start";
		case "checkbox":
		case "select":
		case "text":
			return "center";
		case "group": {
			const content = nodeList(cell.content);
			if (content.some((child) => child?.type === "label")) return "start";
			const fields = content.filter(
				(child) => child && (CONTROL_TYPES.has(child.type) || isComputedText(child)),
			);
			return fields.length === 1 ? typeAlign(fields[0]) : "start";
		}
		default:
			return undefined;
	}
}

/** By the template alone; `undefined` leaves the cell's alignment alone. */
export function cellAlign(
	cells: readonly (SheetElement | undefined)[],
	index: number,
): CellAlign | undefined {
	const align = typeAlign(cells[index]);
	const isFirstColumn = !cells.slice(0, index).some(takesColumn);
	return align && isFirstColumn ? "start" : align;
}

/** The class for a table cell; `column` only where the widths are automatic. */
export const tableCellClass = (
	align: CellAlign | undefined,
	column: AutoColumn | undefined,
) =>
	clsx(
		align && styles[`cell--${align}`],
		column && styles["cell--auto"],
		column?.rollRoom && styles["cell--roll-room"],
	) || undefined;

/**
 * A grid's rows can differ, so a header is centered only when every row with a
 * cell under it centers that cell.
 */
export function gridHeaderAligns(
	headerCols: readonly unknown[],
	rows: readonly (readonly SheetElement[])[],
): CellAlign[] {
	const matched = rows.map((cells) => matchHeaderCells(headerCols, cells, () => true));
	return headerCols.map((_, header) => {
		const under = rows.flatMap((cells, row) => {
			const index = matched[row].indexOf(header);
			return index === -1 ? [] : [cellAlign(cells, index)];
		});
		return under.length > 0 && under.every((align) => align === "center")
			? "center"
			: "start";
	});
}
