import clsx from "clsx";
import {
	type CSSProperties,
	type ReactNode,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import type { AutoTable } from "./auto-columns";
import { type CellAlign, cellAlign, tableCellClass } from "./cell-align";
import styles from "./char-sheet.module.css";
import { DesignContext, type DesignNodeProps } from "./design-node";
import { HeaderCells } from "./HeaderCells";
import { matchHeaderCells, takesColumn, takesHeader } from "./header-match";
import { RowControls } from "./RowControls";
import { templatePlacesRowButton } from "./repeater-context";
import { buildRepeaterRow } from "./repeater-row";
import { focusAfterRemove } from "./row-focus";
import { useHeaderCellIds, useRepeaterRows, useSheetMode } from "./sheet-values";
import { withColumns } from "./style-allowlist";
import type { AddButtonPos, RowLayout, SheetElement } from "./types";

interface RepeaterProps extends DesignNodeProps {
	name: string;
	template: SheetElement[];
	header?: SheetElement[];
	rowLayout?: RowLayout;
	/**
	 * Pre-validated `grid-template-columns` value (see `validateColumns`). When
	 * set, `header` and each row become subgrids of these tracks (see `Grid`).
	 */
	gridTemplateColumns?: string;
	/** Set when the tracks were derived rather than authored; see `autoTable`. */
	auto?: AutoTable;
	rowClass?: string;
	rowStyle?: CSSProperties;
	addLabel?: string;
	addClass?: string;
	addStyle?: CSSProperties;
	addButtonPos?: AddButtonPos;
	min?: number;
	max?: number;
	className?: string;
	style?: CSSProperties;
	/**
	 * Renders one non-marker template node for a given row. The renderer owns
	 * this so recursion, keying, and unknown-type handling stay in one place;
	 * the Repeater only decides how many rows exist and where its own controls go.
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

/**
 * The add / remove controls are owned here, placed by `add_button_pos` or by a
 * `button` with `on_click: { row }` in the template, and gated by `min` / `max`.
 * Row identity is a generated key, not the index, so removing a middle row
 * doesn't remount its siblings. Add/remove keep the stored array index-aligned
 * with the key list.
 */
export function Repeater({
	name,
	template,
	header,
	rowLayout = "stack",
	gridTemplateColumns,
	auto,
	rowClass,
	rowStyle,
	addLabel = "Add",
	addClass,
	addStyle,
	addButtonPos = "bottom",
	min = 0,
	max,
	className,
	style,
	renderCell,
	renderHeaderCell,
	"data-sheet-node": sheetNode,
}: RepeaterProps) {
	const {
		rows: storedRows,
		append,
		removeAt,
		move,
		ensureCount,
		setCount,
	} = useRepeaterRows(name);
	const design = useContext(DesignContext);

	const headerIds = useHeaderCellIds(header);

	const isGrid = gridTemplateColumns != null;

	const isEdit = useSheetMode() === "edit";

	// `col` places a header only on the grid's tracks.
	const cellHeaders = matchHeaderCells(
		(header ?? []).map((cell) => (isGrid ? cell?.col : undefined)),
		template,
		takesHeader,
	);
	// Each header sits over the cell it names, past any button that takes none.
	const headerColumns = isGrid
		? headerIds.map((_, header) => {
				const cell = cellHeaders.indexOf(header);
				return cell === -1
					? undefined
					: template.slice(0, cell).filter(takesColumn).length + 1;
			})
		: undefined;
	const headerAligns = isGrid
		? headerIds.map((_, header): CellAlign => {
				const cell = cellHeaders.indexOf(header);
				return cellAlign(template, cell) === "center" ? "center" : "start";
			})
		: undefined;

	const nextId = useRef(0);
	const makeId = () => `r${nextId.current++}`;
	// Editing clamps the row count up to `min` and at least one so the fields are
	// visible; display mode shows only stored rows.
	const [keys, setKeys] = useState<string[]>(() =>
		Array.from(
			{ length: isEdit ? Math.max(storedRows.length, min, 1) : storedRows.length },
			makeId,
		),
	);

	// Give the stored array a slot for every visible row, so an untouched repeater
	// round-trips as `[{}, ...]` instead of a sparse array. Mount-only.
	// biome-ignore lint/correctness/useExhaustiveDependencies: one-time seed
	useEffect(() => {
		if (isEdit && !design) ensureCount(keys.length);
	}, []);

	// The builder canvas has no add or remove, and `min` changes under it.
	const designCount = Math.max(min, 1);
	useEffect(() => {
		if (design) setCount(designCount);
	}, [design, designCount, setCount]);
	const rowKeys = design
		? Array.from({ length: designCount }, (_, i) => `d${i}`)
		: keys;

	const canAdd = isEdit && (max == null || rowKeys.length < max);
	const canRemove = isEdit && rowKeys.length > min;

	const addRow = () => {
		if (!canAdd) return;
		setKeys((k) => [...k, makeId()]);
		append();
	};
	const removeRow = (rowKey: string, rowIndex: number) => {
		if (!canRemove) return;
		setKeys((k) => k.filter((key) => key !== rowKey));
		removeAt(rowIndex);
	};

	const repeaterRef = useRef<HTMLDivElement>(null);
	const rowsRef = useRef<HTMLDivElement>(null);
	// `count` keeps a repeated message a new node, so it is announced again.
	const [announcement, setAnnouncement] = useState({ text: "", count: 0 });
	const removedFrom = useRef<number | null>(null);

	const moveRow = (rowIndex: number, delta: -1 | 1) => {
		const to = rowIndex + delta;
		setKeys((k) => {
			const next = [...k];
			next.splice(to, 0, ...next.splice(rowIndex, 1));
			return next;
		});
		move(rowIndex, to);
		setAnnouncement(({ count }) => ({
			text: `Moved to position ${to + 1} of ${rowKeys.length}`,
			count: count + 1,
		}));
	};

	useLayoutEffect(() => {
		const index = removedFrom.current;
		if (index === null || !repeaterRef.current || !rowsRef.current) return;
		removedFrom.current = null;
		focusAfterRemove(repeaterRef.current, rowsRef.current, index);
	});

	const templateRemove = templatePlacesRowButton(template, "remove");
	const rowControls = (rowKey: string, rowIndex: number) => {
		if (!isEdit || design) return null;
		const removable = canRemove && !templateRemove;
		if (rowKeys.length < 2 && !removable) return null;
		return (
			<RowControls
				index={rowIndex}
				count={rowKeys.length}
				onMove={(delta) => moveRow(rowIndex, delta)}
				onRemove={
					removable
						? () => {
								removedFrom.current = rowIndex;
								removeRow(rowKey, rowIndex);
							}
						: undefined
				}
			/>
		);
	};

	// The template may place its own add button (`on_click: { row: "add" }`); then
	// the auto-rendered control and its `add_button_pos` stand down entirely.
	const templateAdd = templatePlacesRowButton(template, "add");
	// An explicit add button or "row-end" both sit inline with the last row, so
	// the standalone header/top/bottom placements must stand down. With every row
	// removed there is no last row, and they are the only way back.
	const empty = rowKeys.length === 0;
	const inlineAdd = !empty && (templateAdd || addButtonPos === "row-end");
	const standalonePos = empty && addButtonPos === "row-end" ? "bottom" : addButtonPos;

	const addButton =
		(empty || !templateAdd) && canAdd ? (
			<button
				type="button"
				className={clsx(styles["repeater-add"], addClass)}
				style={addStyle}
				onClick={addRow}
				data-row-add=""
			>
				{addLabel}
			</button>
		) : null;

	const renderRow = (rowKey: string, rowIndex: number) =>
		buildRepeaterRow({
			name,
			template,
			rowKey,
			rowIndex,
			isLast: rowIndex === rowKeys.length - 1,
			rowLayout,
			isGrid,
			rowClass,
			rowStyle,
			addButtonPos,
			addButton,
			canAdd,
			addRow,
			canRemove,
			removeRow,
			controls: rowControls(rowKey, rowIndex),
			headerIds,
			cellHeaders,
			renderCell: (cell, key, i) => {
				if (!isGrid) return renderCell(cell, key, i, undefined);
				const column = takesColumn(cell)
					? auto?.columns[template.slice(0, i).filter(takesColumn).length]
					: undefined;
				return renderCell(cell, key, i, tableCellClass(cellAlign(template, i), column));
			},
		});

	const showHeader = (header != null && header.length > 0) || addButtonPos === "header";

	return (
		<div
			ref={repeaterRef}
			data-repeater=""
			className={clsx(
				styles["repeater"],
				isGrid && styles["repeater--grid"],
				className,
			)}
			style={withColumns(style, gridTemplateColumns)}
			data-sheet-node={sheetNode}
		>
			{showHeader && (
				<div
					className={clsx(
						styles["repeater-header"],
						isGrid && styles["repeater-header--grid"],
					)}
				>
					<HeaderCells
						cells={header ?? []}
						ids={headerIds}
						columns={headerColumns}
						aligns={headerAligns}
						rollRoom={auto?.headerColumns.map(
							(column) => column != null && auto.columns[column].rollRoom,
						)}
						cellClassName={styles["repeater-header-cell"]}
						renderCell={renderHeaderCell}
					/>
					{addButtonPos === "header" && !inlineAdd && addButton}
				</div>
			)}
			{addButtonPos === "top" && !inlineAdd && (
				<div className={auto && styles["auto-add"]}>{addButton}</div>
			)}
			<div
				ref={rowsRef}
				className={clsx(
					styles["repeater-rows"],
					// `display: contents` in grid mode: the wrapper drops out of the box
					// tree so each row is a direct grid item of `.repeater--grid`
					// (a subgrid row needs a real grid ancestor immediately above it).
					isGrid && styles["repeater-rows--grid"],
				)}
			>
				{rowKeys.map((rowKey, i) => renderRow(rowKey, i))}
			</div>
			{standalonePos === "bottom" && !inlineAdd && (
				<div className={auto && styles["auto-add"]}>{addButton}</div>
			)}
			{isEdit && !design && (
				<div role="status" className="visually-hidden">
					<span key={announcement.count}>{announcement.text}</span>
				</div>
			)}
		</div>
	);
}
