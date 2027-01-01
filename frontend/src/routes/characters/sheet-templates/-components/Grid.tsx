import clsx from "clsx";
import { type CSSProperties, type ReactNode, useId } from "react";
import type { AutoTable } from "./auto-columns";
import {
	cellAlign,
	gridHeaderAligns,
	InTableContext,
	tableCellClass,
} from "./cell-align";
import styles from "./char-sheet.module.css";
import { CollapsibleScopeProvider } from "./collapsible-scope";
import type { DesignNodeProps } from "./design-node";
import { HeaderCells } from "./HeaderCells";
import { matchHeaderCells, takesColumn } from "./header-match";
import { nodeList } from "./scope-keys";
import {
	CellHeaderIdProvider,
	KeyedScopeProvider,
	NodeDomIdProvider,
	useCellAriaLabelledBy,
	useHeaderCellIds,
} from "./sheet-values";
import { withColumns } from "./style-allowlist";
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
	 * template grid's shared `template`, or a grid row's `content`) —
	 * unlike `cells`, stable across renders.
	 */
	template: SheetElement[];
	/** Extra author class (prefixed like `class`) for this one row (a `grid_row`'s class). */
	rowClass?: string;
	style?: CSSProperties;
	/** Design mode: a `grid_row` node key; a template grid's rows are not nodes. */
	"data-sheet-node"?: string;
	/** Design mode: a template grid row's index in `items`. */
	"data-grid-item"?: number;
	/** Design mode: the placeholder shown in place of `cells` while the row is empty. */
	empty?: ReactNode;
}

export interface GridHeader {
	cells: SheetElement[];
	className?: string;
	style?: CSSProperties;
	/** Design mode: a `grid_header` node key. */
	"data-sheet-node"?: string;
	/** Design mode: the placeholder shown in place of `cells` while the header is empty. */
	empty?: ReactNode;
}

interface GridProps extends DesignNodeProps {
	name: string;
	/**
	 * Pre-validated `grid-template-columns` value (see `validateColumns`), or
	 * the derived one; undefined for a table with no cells to derive from.
	 */
	gridTemplateColumns?: string;
	/** Set when the tracks were derived rather than authored; see `autoTable`. */
	auto?: AutoTable;
	/** Extra author class (prefixed like `class`) applied to every row wrapper. */
	rowClass?: string;
	/** Applied to every row wrapper, under the row's own `style`. */
	rowStyle?: CSSProperties;
	className?: string;
	style?: CSSProperties;
	header?: GridHeader;
	rows: GridRow[];
	/**
	 * Renders one cell of a data row. The renderer owns this so recursion, keying
	 * and unknown-type handling stay in one place; Grid only decides the row set
	 * and the layout.
	 */
	renderCell: (
		cell: SheetElement,
		rowKey: string,
		cellIndex: number,
		cellClass: string | undefined,
	) => ReactNode;
	/** Renders one header cell. Same rationale as `renderCell`. */
	renderHeaderCell: (cell: SheetElement, index: number) => ReactNode;
}

const isLiteralLabel = (cell: SheetElement | undefined) =>
	cell?.type === "label" || (cell?.type === "text" && cell.formula == null);

const hasOwnLabel = (cell: SheetElement | undefined) =>
	cell?.type === "group" &&
	nodeList(cell.content).some((child) => child?.type === "label");

/**
 * Each row renders into its own keyed sub-scope, so values nest as
 * `<grid id>: { <row id>: { <field id>: value } }`. The header and each row are
 * subgrids (see `char-sheet.module.css`) so cells align across rows; a header cell may
 * pin itself with `col`.
 */
export function Grid({
	name,
	gridTemplateColumns,
	auto,
	rowClass,
	rowStyle,
	className,
	style,
	header,
	rows,
	renderCell,
	renderHeaderCell,
	"data-sheet-node": sheetNode,
}: GridProps) {
	const baseId = useId();
	const outerLabelledBy = useCellAriaLabelledBy();
	const headerIds = useHeaderCellIds(header?.cells);
	const headerCols = (header?.cells ?? []).map((cell) => cell?.col);

	const renderRowCells = (row: GridRow, rowIndex: number) => {
		const rowLabelId = isLiteralLabel(row.cells[0])
			? `${baseId}-r${rowIndex}`
			: undefined;
		const cellHeaders = matchHeaderCells(headerCols, row.cells, () => true);
		return row.cells.map((cell, ci) => {
			const column = takesColumn(cell)
				? auto?.columns[row.cells.slice(0, ci).filter(takesColumn).length]
				: undefined;
			const content = renderCell(
				cell,
				row.key,
				ci,
				tableCellClass(cellAlign(row.cells, ci), column),
			);
			const key = cell?.id || `cell-${ci}`;
			if (ci === 0 && rowLabelId != null) {
				return (
					<NodeDomIdProvider key={key} id={rowLabelId}>
						{content}
					</NodeDomIdProvider>
				);
			}
			const headerIndex = cellHeaders[ci];
			const labelledBy =
				[rowLabelId, headerIndex == null ? undefined : headerIds[headerIndex]]
					.filter(Boolean)
					.join(" ") || outerLabelledBy;
			return (
				<CellHeaderIdProvider
					key={key}
					headerId={hasOwnLabel(cell) ? undefined : labelledBy}
				>
					{content}
				</CellHeaderIdProvider>
			);
		});
	};

	return (
		<div
			className={clsx(styles["grid"], className)}
			style={withColumns(style, gridTemplateColumns)}
			data-sheet-node={sheetNode}
		>
			{header != null && (header.cells.length > 0 || header.empty != null) && (
				<div
					className={clsx(styles["grid-header"], header.className)}
					style={header.style}
					data-sheet-node={header["data-sheet-node"]}
				>
					{header.empty}
					<HeaderCells
						cells={header.cells}
						ids={headerIds}
						aligns={gridHeaderAligns(
							headerCols,
							rows.map((row) => row.cells),
						)}
						rollRoom={auto?.headerColumns.map(
							(column) => column != null && auto.columns[column].rollRoom,
						)}
						renderCell={renderHeaderCell}
					/>
				</div>
			)}
			{rows.map((row, rowIndex) => (
				<KeyedScopeProvider
					key={row.key}
					name={name}
					itemKey={row.storeKey}
					template={row.template}
				>
					<CollapsibleScopeProvider>
						<InTableContext.Provider value>
							<div
								className={clsx(styles["grid-row"], rowClass, row.rowClass)}
								style={{ ...rowStyle, ...row.style }}
								data-sheet-node={row["data-sheet-node"]}
								data-grid-item={row["data-grid-item"]}
							>
								{row.empty}
								{renderRowCells(row, rowIndex)}
							</div>
						</InTableContext.Provider>
					</CollapsibleScopeProvider>
				</KeyedScopeProvider>
			))}
		</div>
	);
}
