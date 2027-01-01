// What may go where: each element type's slots, and the rules for placing a node.

import { CONTROL_TYPES } from "../-components/control-types";
import { hasLabel, hasSeveralControls } from "../-components/group-layout";
import { type NodePath, ROOT_SLOT } from "../-components/node-path";
import { isRepeaterRowAction } from "../-components/repeater-context";
import type { SheetElement } from "../-components/types";
import { hasClassToken, isComputed } from "./group-field";
import { CHILD_KEYS, flowAt, getNode, type Layout, outerLists } from "./paths";

export type ElementType = SheetElement["type"];

export interface SlotDescriptor {
	/** The key holding the child array. */
	key: string;
	label: string;
	/** Whether a node of `type` may exist in this slot at all. */
	accepts: (type: ElementType) => boolean;
	/**
	 * A narrower rule for what the Add menu offers, given the node holding the
	 * slot. Kept apart from `accepts` because a tree that already breaks it (two
	 * labels in a group, say) is still valid.
	 */
	offers?: (node: SheetElement, parent: SheetElement) => boolean;
	/** Which way children lay out; vertical when absent. */
	axis?: (parent: SheetElement) => Axis;
}

export type Axis = "horizontal" | "vertical";

const horizontal = (): Axis => "horizontal";

const isGridOnly = (type: ElementType) => type === "grid_row" || type === "grid_header";
const anyContent = (type: ElementType) => !isGridOnly(type);
// Headers describe a column across every row, so a `label` (which wires to one control) is wrong there.
const headerContent = (type: ElementType) => anyContent(type) && type !== "label";

const contentSlot = (label = "Content"): SlotDescriptor => ({
	key: "content",
	label,
	accepts: anyContent,
});

const GROUP_INSERTABLE = new Set<ElementType>([...CONTROL_TYPES, "label", "text"]);

// A group exists to tie one label to a field: a second label, or text beside a
// label with no field, is just more text, so the menu doesn't offer them.
function groupOffers(node: SheetElement, group: SheetElement): boolean {
	if (CONTROL_TYPES.has(node.type) || isComputed(node)) return true;
	const content = (group as { content?: SheetElement[] }).content ?? [];
	if (node.type === "label") return !content.some((child) => child.type === "label");
	if (node.type === "text") {
		return content.some((child) => CONTROL_TYPES.has(child.type) || isComputed(child));
	}
	return false;
}

// A grid reads only its first header, so a second one is never offered.
function gridOffers(node: SheetElement, grid: SheetElement): boolean {
	if (node.type !== "grid_header") return true;
	const content = (grid as { content?: SheetElement[] }).content ?? [];
	return !content.some((child) => child.type === "grid_header");
}

const SLOTS: Record<ElementType, readonly SlotDescriptor[]> = {
	section: [
		{
			...contentSlot(),
			axis: (parent) =>
				(parent as { orient_children?: unknown }).orient_children === "horizontal"
					? "horizontal"
					: "vertical",
		},
	],
	group: [
		{
			...contentSlot(),
			accepts: (type) => GROUP_INSERTABLE.has(type),
			offers: groupOffers,
			axis: (parent) =>
				hasClassToken((parent as { class?: string }).class, "stacked")
					? "vertical"
					: "horizontal",
		},
	],
	collapsible: [contentSlot()],
	"collapsible-toggle": [],
	input: [],
	textarea: [],
	checkbox: [],
	select: [],
	label: [],
	header: [],
	text: [],
	grid: [{ key: "content", label: "Rows", accepts: isGridOnly, offers: gridOffers }],
	template_grid: [
		{ key: "template", label: "Row template", accepts: anyContent, axis: horizontal },
		{ key: "header", label: "Header", accepts: headerContent, axis: horizontal },
	],
	repeater: [
		{
			...contentSlot("Row template"),
			axis: (parent) => {
				const { row_layout, columns } = parent as {
					row_layout?: unknown;
					columns?: unknown;
				};
				return row_layout === "row" || row_layout === "table" || columns != null
					? "horizontal"
					: "vertical";
			},
		},
		{ key: "header", label: "Header", accepts: headerContent, axis: horizontal },
	],
	grid_row: [{ ...contentSlot("Cells"), axis: horizontal }],
	grid_header: [
		{ key: "content", label: "Cells", accepts: headerContent, axis: horizontal },
	],
	list: [contentSlot()],
	loop: [contentSlot()],
	button: [],
};

export function slotsOf(node: SheetElement): readonly SlotDescriptor[] {
	return SLOTS[node.type];
}

// Insertion only: a template that already holds other types at the root still loads and edits.
const ROOT_SLOT_DESCRIPTOR: SlotDescriptor = {
	key: ROOT_SLOT,
	label: "Template",
	accepts: (type) => type === "section" || type === "collapsible",
};

/** The `on_click` of a button that acts on its row, else `null`. */
const rowAction = (node: SheetElement) =>
	node.type === "button" && isRepeaterRowAction(node.on_click) ? node.on_click : null;

const isRowButton = (node: SheetElement) => rowAction(node) !== null;

const isRowRemoveButton = (node: SheetElement) => rowAction(node)?.row === "remove";

/**
 * Paths, relative to a repeater, of the row-remove buttons in its template, in
 * document order. A nested repeater's own template is skipped.
 */
export function rowRemoveButtonPaths(repeater: SheetElement): NodePath[] {
	const found: NodePath[] = [];
	const walk = (node: SheetElement, prefix: NodePath, top: boolean) => {
		if (!top && node.type === "repeater") return;
		if (!top && isRowRemoveButton(node)) found.push(prefix);
		for (const key of CHILD_KEYS) {
			if (top && key !== "content") continue;
			const children = (node as unknown as Record<string, unknown>)[key];
			if (!Array.isArray(children)) continue;
			children.forEach((child, i) => {
				walk(child as SheetElement, [...prefix, key, i], false);
			});
		}
	};
	walk(repeater, [], true);
	return found;
}

function insideRepeaterTemplate(layout: Layout, listPath: NodePath): boolean {
	return outerLists(listPath).some(
		(list) =>
			list[list.length - 1] === "content" &&
			getNode(layout, list.slice(0, -1))?.type === "repeater",
	);
}

/** Whether `node` holds a row button that `listPath` would leave without rows to act on. */
export function strandsRowButton(
	layout: Layout,
	listPath: NodePath,
	node: SheetElement,
): boolean {
	if (insideRepeaterTemplate(layout, listPath)) return false;
	// A repeater inside the block brings the rows for its own buttons.
	const holdsOne = (candidate: SheetElement): boolean =>
		candidate.type !== "repeater" &&
		(isRowButton(candidate) ||
			CHILD_KEYS.some((key) => {
				const children = (candidate as unknown as Record<string, unknown>)[key];
				return Array.isArray(children) && children.some(holdsOne);
			}));
	return holdsOne(node);
}

/** Which way the children of `parentPath`'s `slot` lay out; the template root is vertical. */
export function slotAxis(
	layout: Layout,
	parentPath: NodePath | null,
	slot: string,
): Axis {
	const parent = parentPath ? getNode(layout, parentPath) : undefined;
	if (!parent) return "vertical";
	// A labelled group side by side with others stacks its one control.
	if (
		parentPath &&
		parent.type === "group" &&
		flowAt(layout, parentPath) === "row" &&
		hasLabel(parent) &&
		!hasSeveralControls(parent) &&
		!hasClassToken((parent as { class?: string }).class, "inline")
	) {
		return "vertical";
	}
	const rule = slotsOf(parent).find((candidate) => candidate.key === slot);
	return rule?.axis?.(parent) ?? "vertical";
}

/** Whether `node` may be placed in `parentPath`'s `slot` (`null`: the template root). */
export function canInsert(
	layout: Layout,
	parentPath: NodePath | null,
	slot: string,
	node: SheetElement,
): boolean {
	let slotDescriptor: SlotDescriptor | undefined = ROOT_SLOT_DESCRIPTOR;
	if (parentPath) {
		const parent = getNode(layout, parentPath);
		slotDescriptor =
			parent && slotsOf(parent).find((candidate) => candidate.key === slot);
	} else if (slot !== ROOT_SLOT) {
		slotDescriptor = undefined;
	}
	if (!slotDescriptor?.accepts(node.type)) return false;
	if (isRowButton(node)) {
		return insideRepeaterTemplate(layout, [...(parentPath ?? []), slot]);
	}
	return true;
}

/** Whether the Add menu should offer `node` there: `canInsert` plus the slot's `offers` rule. */
export function canOffer(
	layout: Layout,
	parentPath: NodePath | null,
	slot: string,
	node: SheetElement,
): boolean {
	if (!canInsert(layout, parentPath, slot, node)) return false;
	const parent = parentPath ? getNode(layout, parentPath) : undefined;
	if (!parent) return true;
	const rule = slotsOf(parent).find((candidate) => candidate.key === slot);
	return rule?.offers?.(node, parent) ?? true;
}
