// A `button` with `on_click: { row }` only marks the spot in the row template;
// it binds to the enclosing repeater by position and reads the callbacks and
// `min`/`max` gating from this context, which `Repeater` publishes once per row.

import { createContext, type ReactNode, useContext } from "react";
import type { RepeaterRowAction, SheetElement } from "./types";

export interface RepeaterRowActions {
	/** Append a row (no-op at `max`). */
	addRow: () => void;
	/** Remove the row this context wraps (no-op at `min`). */
	removeRow: () => void;
	canAdd: boolean;
	canRemove: boolean;
	/** True only for the last row — where the single "add" button renders. */
	isLastRow: boolean;
}

const RepeaterRowActionsContext = createContext<RepeaterRowActions | null>(null);

export function RepeaterRowActionsProvider({
	value,
	children,
}: {
	value: RepeaterRowActions;
	children: ReactNode;
}) {
	return (
		<RepeaterRowActionsContext.Provider value={value}>
			{children}
		</RepeaterRowActionsContext.Provider>
	);
}

export function useRepeaterRowActions(): RepeaterRowActions | null {
	return useContext(RepeaterRowActionsContext);
}

/**
 * Narrows a `button`'s `on_click` to the add / remove-row variant. Takes
 * `unknown` because the backend doesn't require `on_click`, so a malformed sheet
 * can hand this `undefined` or a non-object.
 */
export function isRepeaterRowAction(action: unknown): action is RepeaterRowAction {
	return typeof action === "object" && action !== null && "row" in action;
}

/**
 * The single "add" button shows on the last row only and hides at `max`;
 * "remove" shows on every row and hides at `min`.
 */
export function shouldRenderRowAction(
	row: "add" | "remove",
	actions: RepeaterRowActions,
): boolean {
	return row === "add" ? actions.isLastRow && actions.canAdd : actions.canRemove;
}

/**
 * True when the row template (walked recursively) places its own add or remove
 * button, so `Repeater` leaves out its own. A nested repeater's buttons act on
 * its rows, not these.
 */
export function templatePlacesRowButton(
	nodes: SheetElement[],
	row: "add" | "remove",
): boolean {
	return nodes.some((node) => {
		if (node?.type === "repeater") return false;
		if (
			node?.type === "button" &&
			isRepeaterRowAction(node.on_click) &&
			node.on_click.row === row
		) {
			return true;
		}
		const { content, template } = (node ?? {}) as {
			content?: SheetElement[];
			template?: SheetElement[];
		};
		return [content, template].some(
			(children) => Array.isArray(children) && templatePlacesRowButton(children, row),
		);
	});
}
