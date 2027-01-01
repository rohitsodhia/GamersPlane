// Where a node sits decides a `group`'s default label position; the renderer and
// the builder both ask here.

import { isNode, nodeList } from "./scope-keys";
import { isValidColumnTrack } from "./style-allowlist";
import type { SheetElement } from "./types";

/**
 * `row`: side by side, in a horizontal section or a `row_layout: "row"`
 * repeater row. `column`: stacked. `cell`: anywhere else, such as a table.
 */
export type Flow = "column" | "row" | "cell";

/** The flow of `parent`'s children, given the flow `parent` itself sits in. */
export function childFlow(parent: SheetElement, inherited: Flow): Flow {
	switch (parent.type) {
		case "section":
			return parent.orient_children === "horizontal" ? "row" : "column";
		case "collapsible":
		case "list":
			return "column";
		case "loop":
			return inherited;
		case "repeater": {
			const { columns, row_layout: rowLayout } = parent;
			const table =
				rowLayout === "table" ||
				(Array.isArray(columns) && columns.some(isValidColumnTrack));
			if (table) return "cell";
			return rowLayout === "row" ? "row" : "column";
		}
		default:
			return "cell";
	}
}

const contentOf = (group: SheetElement) =>
	nodeList((group as { content?: SheetElement[] }).content).filter(isNode);

export const hasLabel = (group: SheetElement) =>
	contentOf(group).some((child) => child.type === "label");

/** Whether more than one thing sits beside the label; a loop is many by itself. */
export function hasSeveralControls(group: SheetElement): boolean {
	const others = contentOf(group).filter((child) => child.type !== "label");
	return others.length > 1 || others[0]?.type === "loop";
}

const isComputed = (node: SheetElement) => node.type === "text" && node.formula != null;

/** The group's one control or value, not counting literal text such as a unit. */
function soleValue(group: SheetElement): SheetElement | undefined {
	const others = contentOf(group).filter(
		(child) => child.type !== "label" && !(child.type === "text" && !isComputed(child)),
	);
	return others.length === 1 ? others[0] : undefined;
}

/** Whether the group holds one number: a whole number input or a calculated value. */
export function isNumberGroup(group: SheetElement): boolean {
	const only = soleValue(group);
	return (
		only !== undefined &&
		(isComputed(only) || (only.type === "input" && only.value_type === "int"))
	);
}

/**
 * Whether the group's one control or value is narrow enough to stay beside its
 * label on a narrow sheet.
 */
export function isShortGroup(group: SheetElement): boolean {
	return isNumberGroup(group) || soleValue(group)?.type === "checkbox";
}
