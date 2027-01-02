// Column widths for a table that sets no `columns`, worked out from the template
// alone so that they don't move with the values, the mode, or the host page.

import { CONTROL_TYPES } from "./control-types";
import { matchHeaderCells, takesColumn, takesHeader } from "./header-match";
import { templatePlacesRowButton } from "./repeater-context";
import { isNode, nodeList } from "./scope-keys";
import type { RollSpec, SheetElement, SheetSize } from "./types";
import { wholeNumberSize } from "./whole-number";

export interface AutoColumn {
	/** The track the renderer uses. */
	track: string;
	/**
	 * The track to write into `columns`. It can differ, as a renderer track may
	 * rely on the minimum widths that only an automatic table puts on its cells.
	 */
	custom: string;
	/** A roll icon follows this column's content, and needs room before the next. */
	rollRoom: boolean;
}

export interface AutoTable {
	columns: AutoColumn[];
	/** 0-based column under each header cell, by header index. */
	headerColumns: (number | undefined)[];
}

/** In step with the `.size-*` rules in `char-sheet.module.css`. */
const SIZE_REM: Record<Exclude<SheetSize, "full">, number> = {
	xs: 2.5,
	sm: 3.75,
	md: 6.25,
	lg: 12.5,
};

type Kind =
	| { type: "flexGroup" | "nested" | "richText" | "text" }
	| { type: "whole" | "label" | "content" | "checkbox" | "select" }
	| { type: "sized"; rem: number };

/** A column whose cells differ takes the highest ranked of their kinds. */
const RANK: Record<Kind["type"], number> = {
	flexGroup: 9,
	richText: 8,
	nested: 7,
	text: 6,
	whole: 5,
	label: 4,
	select: 3.5,
	content: 3,
	sized: 2,
	checkbox: 1,
};

const TRACKS: Record<Exclude<Kind["type"], "sized">, string> = {
	flexGroup: "minmax(max-content, 1fr)",
	richText: "minmax(15rem, 1fr)",
	nested: "minmax(10rem, 1fr)",
	text: "minmax(7rem, 1fr)",
	whole: "max-content",
	label: "fit-content(var(--char-sheet-table-label-col))",
	content: "fit-content(10rem)",
	select: "fit-content(10rem)",
	checkbox: "min-content",
};

const NESTED_TYPES: ReadonlySet<string> = new Set([
	"section",
	"list",
	"loop",
	"repeater",
	"grid",
	"template_grid",
	"header",
]);

const isComputed = (cell: SheetElement) => cell.type === "text" && cell.formula != null;

const isFlexible = (kind: Kind) =>
	kind.type === "text" || kind.type === "richText" || kind.type === "nested";

function sizedKind(size: unknown): Kind | undefined {
	if (size === "full") return { type: "text" };
	return typeof size === "string" && Object.hasOwn(SIZE_REM, size)
		? { type: "sized", rem: SIZE_REM[size as keyof typeof SIZE_REM] }
		: undefined;
}

function cellKind(cell: SheetElement, isFirstColumn: boolean): Kind {
	switch (cell.type) {
		case "label":
			return { type: isFirstColumn ? "label" : "content" };
		case "text":
			if (cell.formula == null) {
				return { type: isFirstColumn ? "label" : "content" };
			}
			return sizedKind(cell.size) ?? { type: "content" };
		case "input": {
			const sized = sizedKind(cell.size);
			if (sized) return sized;
			return cell.value_type === "int"
				? (sizedKind(wholeNumberSize(cell.maxlength)) as Kind)
				: { type: "text" };
		}
		case "textarea":
			return { type: cell.richtext ? "richText" : "text" };
		case "select":
			return sizedKind(cell.size) ?? { type: "select" };
		case "checkbox":
			return { type: "checkbox" };
		case "button":
		case "collapsible-toggle":
			return { type: "whole" };
		case "group":
			return groupKind(cell.content, isFirstColumn);
		default:
			return { type: NESTED_TYPES.has(cell.type) ? "nested" : "content" };
	}
}

function groupKind(content: SheetElement[], isFirstColumn: boolean): Kind {
	const children = nodeList(content).filter(isNode);
	const fields = children.filter((c) => CONTROL_TYPES.has(c.type) || isComputed(c));
	if (fields.length === 0) {
		return { type: isFirstColumn ? "label" : "content" };
	}
	const hasLabel = children.some((c) => c.type === "label");
	if (!hasLabel && fields.length === 1) return cellKind(fields[0], false);
	const flexible = fields.some((field) => isFlexible(cellKind(field, false)));
	return { type: flexible ? "flexGroup" : "whole" };
}

/** Whether `cell`, or something in it, has a roll whose icon takes its default place. */
function hasDefaultRoll(cell: SheetElement): boolean {
	const { roll, content } = cell as { roll?: RollSpec; content?: unknown };
	if (roll != null && roll.icon?.x == null && roll.icon?.y == null) return true;
	return (
		cell.type === "group" &&
		nodeList(content as SheetElement[]).some((c) => isNode(c) && hasDefaultRoll(c))
	);
}

function columnOf(kinds: Kind[], rollRoom: boolean): AutoColumn {
	const top = kinds.reduce<Kind>(
		(best, kind) => (RANK[kind.type] > RANK[best.type] ? kind : best),
		kinds[0] ?? { type: "content" },
	);
	if (top.type === "sized") {
		const rem = Math.max(...kinds.map((k) => (k.type === "sized" ? k.rem : 0)));
		return { track: "min-content", custom: `minmax(${rem}rem, min-content)`, rollRoom };
	}
	// A text box sharing a column with a cell that mustn't be squashed.
	const type =
		isFlexible(top) && kinds.some((k) => k.type === "whole") ? "flexGroup" : top.type;
	const track = TRACKS[type as keyof typeof TRACKS];
	return { track, custom: track, rollRoom };
}

/** The rows of cells and the header of a table, as far as its template says. */
function tableParts(node: SheetElement): {
	rows: SheetElement[][];
	header: SheetElement[];
} {
	const nodes = (list: unknown) => nodeList(list as SheetElement[]).filter(isNode);
	switch (node.type) {
		case "template_grid": {
			const label = { type: "text", text: "", roll: node.label_roll } as SheetElement;
			return {
				rows: [[label, ...nodes(node.template)]],
				header: nodes(node.header),
			};
		}
		case "grid": {
			const content = nodes(node.content);
			return {
				rows: content.flatMap((c) => (c.type === "grid_row" ? [nodes(c.content)] : [])),
				header: nodes(content.find((c) => c.type === "grid_header")?.content),
			};
		}
		case "repeater":
			return { rows: [nodes(node.content)], header: nodes(node.header) };
		default:
			return { rows: [], header: [] };
	}
}

export function autoTable(node: SheetElement): AutoTable {
	const { rows, header } = tableParts(node);
	const cellRows = rows.map((cells) => cells.filter(takesColumn));
	const headerCols = header.map((cell) => cell.col);
	const pinnedEnd = Math.max(
		0,
		...headerCols.map((col) => (Number.isInteger(col) ? (col as number) : 0)),
	);
	// Stand-ins past the widest row give every header a column, cell or none.
	const widest = Math.max(0, ...cellRows.map((cells) => cells.length));
	const reach = Math.max(widest, pinnedEnd) + header.length;
	const headerColumns: (number | undefined)[] = header.map(() => undefined);
	for (const cells of cellRows.length > 0 ? cellRows : [[]]) {
		const padded = Array.from(
			{ length: reach },
			(_, i) => cells[i] ?? ({ type: "text" } as SheetElement),
		);
		const matched = matchHeaderCells(
			headerCols,
			padded,
			node.type === "repeater" ? takesHeader : () => true,
		);
		matched.forEach((h, column) => {
			if (h != null) headerColumns[h] ??= column;
		});
	}

	const count = Math.max(widest, ...headerColumns.map((c) => (c ?? -1) + 1));
	const columns = Array.from({ length: count }, (_, i) => {
		const cells = cellRows.flatMap((row) => (row[i] ? [row[i]] : []));
		return columnOf(
			cells.map((cell) => cellKind(cell, i === 0)),
			cells.some(hasDefaultRoll),
		);
	});
	// The add button trailing the last row sits in a column of its own.
	if (
		node.type === "repeater" &&
		node.add_button_pos === "row-end" &&
		!templatePlacesRowButton(rows[0], "add")
	) {
		columns.push(columnOf([{ type: "whole" }], false));
	}
	return { columns, headerColumns };
}
