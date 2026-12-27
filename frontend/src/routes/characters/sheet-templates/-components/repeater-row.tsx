import clsx from "clsx";
import type { ReactNode } from "react";
import styles from "./char-sheet.module.css";
import { CollapsibleScopeProvider } from "./collapsible-scope";
import { RepeaterRowActionsProvider } from "./repeater-context";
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
	addButtonPos: AddButtonPos;
	/** The auto-rendered add control for a trailing "row-end" slot, or null (at `max`, or template places its own). */
	addButton: ReactNode;
	canAdd: boolean;
	addRow: () => void;
	canRemove: boolean;
	removeRow: (rowKey: string, rowIndex: number) => void;
	/** From `useHeaderCellIds`: which header id (if any) each headerable cell picks up. */
	headerIds: string[];
	isHeaderable: (type: string) => boolean;
	renderCell: (cell: SheetElement, rowKey: string, cellIndex: number) => ReactNode;
}

/**
 * Walks `template` in order, wiring headerable cells to their header's
 * `aria-labelledby` id, then wraps the row in its value scope and
 * add/remove-action context.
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
	addButtonPos,
	addButton,
	canAdd,
	addRow,
	canRemove,
	removeRow,
	headerIds,
	isHeaderable,
	renderCell,
}: RepeaterRowParams): ReactNode {
	const cells: ReactNode[] = [];
	// Advances only on headerable cells, so toggles/collapsibles/action buttons
	// in between don't shift the column alignment with `headerIds`.
	let fieldPos = 0;

	template.forEach((node, i) => {
		if (isHeaderable(node.type)) {
			const headerId = headerIds[fieldPos++];
			cells.push(
				<CellHeaderIdProvider key={node.id ?? `cell-${i}`} headerId={headerId}>
					{renderCell(node, rowKey, i)}
				</CellHeaderIdProvider>,
			);
			return;
		}
		cells.push(renderCell(node, rowKey, i));
	});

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
				<RepeaterRowActionsProvider
					value={{
						addRow,
						removeRow: () => removeRow(rowKey, rowIndex),
						canAdd,
						canRemove,
						isLastRow: isLast,
					}}
				>
					<div
						className={clsx(
							styles["repeater-row"],
							styles[`repeater-row--${rowLayout}`],
							isGrid && styles["repeater-row--grid"],
							rowClass,
						)}
					>
						{cells}
					</div>
				</RepeaterRowActionsProvider>
			</CollapsibleScopeProvider>
		</ScopeProvider>
	);
}
