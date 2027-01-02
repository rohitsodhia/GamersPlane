import clsx from "clsx";
import { type CSSProperties, Fragment, type ReactNode } from "react";
import { ROW_ATTR } from "./active-row";
import { InTableContext } from "./cell-align";
import styles from "./char-sheet.module.css";
import { CollapsibleScopeProvider } from "./collapsible-scope";
import {
	isRepeaterRowAction,
	type RepeaterRowActions,
	RepeaterRowActionsProvider,
	shouldRenderRowAction,
} from "./repeater-context";
import { CellHeaderIdProvider, ScopeProvider } from "./sheet-values";
import type { AddButtonPos, RowLayout, SheetElement } from "./types";

export interface RepeaterRowParams {
	name: string;
	template: SheetElement[];
	rowKey: string;
	rowIndex: number;
	isLast: boolean;
	rowLayout: RowLayout;
	isGrid: boolean;
	rowClass?: string;
	rowStyle?: CSSProperties;
	addButtonPos: AddButtonPos;
	/** The auto-rendered add control for a trailing "row-end" slot, or null (at `max`, or template places its own). */
	addButton: ReactNode;
	canAdd: boolean;
	addRow: () => void;
	canRemove: boolean;
	removeRow: (rowKey: string, rowIndex: number) => void;
	/** The row's floating move / remove strip, if it has one. */
	controls: ReactNode;
	headerIds: string[];
	/** From `matchHeaderCells`: the header index naming each template node. */
	cellHeaders: (number | undefined)[];
	renderCell: (cell: SheetElement, rowKey: string, cellIndex: number) => ReactNode;
}

/**
 * Walks `template` in order, wiring each cell to its header's `aria-labelledby`
 * id, then wraps the row in its value scope and add/remove-action context.
 */
export function buildRepeaterRow({
	name,
	template,
	rowKey,
	rowIndex,
	isLast,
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
	controls,
	headerIds,
	cellHeaders,
	renderCell,
}: RepeaterRowParams): ReactNode {
	const actions: RepeaterRowActions = {
		addRow,
		removeRow: () => removeRow(rowKey, rowIndex),
		canAdd,
		canRemove,
		isLastRow: isLast,
	};
	const namesAfter = (i: number) =>
		cellHeaders.slice(i + 1).some((header) => header != null);

	const cells: ReactNode[] = template.map((node, i) => {
		const header = cellHeaders[i];
		// A hidden add / remove button keeps its track, or the fields after it would
		// slide out from under their headers.
		if (
			isGrid &&
			node?.type === "button" &&
			isRepeaterRowAction(node.on_click) &&
			!shouldRenderRowAction(node.on_click.row, actions) &&
			namesAfter(i)
		) {
			return <span key={node.id || `cell-${i}`} />;
		}
		if (header == null) return renderCell(node, rowKey, i);
		return (
			<CellHeaderIdProvider key={node?.id || `cell-${i}`} headerId={headerIds[header]}>
				{renderCell(node, rowKey, i)}
			</CellHeaderIdProvider>
		);
	});

	// After the fields and before the trailing add button, which is the tab order.
	if (controls) cells.push(<Fragment key="row-controls">{controls}</Fragment>);

	if (isLast && addButtonPos === "row-end" && addButton) {
		cells.push(
			<span key="add-end" className={styles["repeater-add-cell"]}>
				{addButton}
			</span>,
		);
	}

	return (
		<ScopeProvider key={rowKey} name={name} index={rowIndex} template={template}>
			<CollapsibleScopeProvider>
				<RepeaterRowActionsProvider value={actions}>
					<InTableContext.Provider value={isGrid}>
						<div
							className={clsx(
								styles["repeater-row"],
								// A `table` row is dressed as a `row` one with columns.
								styles[`repeater-row--${rowLayout === "table" ? "row" : rowLayout}`],
								isGrid && styles["repeater-row--grid"],
								rowClass,
							)}
							style={rowStyle}
							{...(controls ? { [ROW_ATTR]: "" } : {})}
						>
							{cells}
						</div>
					</InTableContext.Provider>
				</RepeaterRowActionsProvider>
			</CollapsibleScopeProvider>
		</ScopeProvider>
	);
}
