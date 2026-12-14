import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import styles from "./char-sheet.module.css";
import { CollapsibleScopeProvider } from "./collapsible-scope";
import type { DesignNodeProps } from "./design-node";
import { KeyedScopeProvider } from "./sheet-values";
import type { SheetElement } from "./types";

export interface GridRow {
	/** The row's author-facing key (`str` in `stats.str.*`). */
	key: string;
	/**
	 * Store key this row's fields nest under: the row's server-minted id (see
	 * `GridItem.id`), falling back to `key` for a row that has none.
	 */
	storeKey: string;
	/** Cells in column order; cell 0 is normally the row label. */
	cells: SheetElement[];
	/**
	 * The author-written cells whose fields make up the row's value scope (the
	 * compact form's shared `row` template, or the explicit row's `content`) —
	 * unlike `cells`, stable across renders.
	 */
	template: SheetElement[];
	/** Extra author class (prefixed like `class`) for this one row (explicit form's `grid_row` class). */
	rowClass?: string;
	/** Design mode: the explicit form's `grid_row` node key; the compact form's rows are not nodes. */
	"data-sheet-node"?: string;
	/** Design mode: the compact form's index in `items`. */
	"data-grid-item"?: number;
}

export interface GridHeader {
	cells: SheetElement[];
	/** Design mode: the explicit form's `grid_header` node key. */
	"data-sheet-node"?: string;
}

interface GridProps extends DesignNodeProps {
	name: string;
	/**
	 * Pre-validated `grid-template-columns` value (see `validateColumns`), or
	 * undefined for none — then the tracks come from a helper class on the grid
	 * or the `.grid` module fallback.
	 */
	gridTemplateColumns?: string;
	/** Extra author class (prefixed like `class`) applied to every row wrapper. */
	rowClass?: string;
	className?: string;
	style?: CSSProperties;
	header?: GridHeader;
	rows: GridRow[];
	/**
	 * Renders one cell of a data row. The renderer owns this so recursion, keying
	 * and unknown-type handling stay in one place; Grid only decides the row set
	 * and the layout.
	 */
	renderCell: (cell: SheetElement, rowKey: string, cellIndex: number) => ReactNode;
	/** Renders one header cell. Same rationale as `renderCell`. */
	renderHeaderCell: (cell: SheetElement, index: number) => ReactNode;
}

/**
 * Each row renders into its own keyed sub-scope, so values nest as
 * `<grid id>: { <row id>: { <field id>: value } }`. The header and each row are
 * subgrids (see `char-sheet.css`) so cells align across rows; a header cell may
 * pin itself with `col`.
 */
export function Grid({
	name,
	gridTemplateColumns,
	rowClass,
	className,
	style,
	header,
	rows,
	renderCell,
	renderHeaderCell,
	"data-sheet-node": sheetNode,
}: GridProps) {
	// Applied after the author's `styles`, and inline, so neither a schema
	// `styles` nor a helper class can override the track list.
	const gridStyle: CSSProperties | undefined = gridTemplateColumns
		? { ...style, gridTemplateColumns }
		: style;

	return (
		<div
			className={clsx(styles["grid"], className)}
			style={gridStyle}
			data-sheet-node={sheetNode}
		>
			{header != null && header.cells.length > 0 && (
				<div
					className={styles["grid-header"]}
					data-sheet-node={header["data-sheet-node"]}
				>
					{header.cells.map((cell, i) => (
						<div
							key={cell.id ?? `h${i}`}
							className={styles["grid-header-cell"]}
							style={
								typeof cell.col === "number" ? { gridColumn: cell.col } : undefined
							}
						>
							{renderHeaderCell(cell, i)}
						</div>
					))}
				</div>
			)}
			{rows.map((row) => (
				<KeyedScopeProvider
					key={row.key}
					name={name}
					itemKey={row.storeKey}
					template={row.template}
				>
					<CollapsibleScopeProvider>
						<div
							className={clsx(styles["grid-row"], rowClass, row.rowClass)}
							data-sheet-node={row["data-sheet-node"]}
							data-grid-item={row["data-grid-item"]}
						>
							{row.cells.map((cell, ci) => renderCell(cell, row.key, ci))}
						</div>
					</CollapsibleScopeProvider>
				</KeyedScopeProvider>
			))}
		</div>
	);
}
