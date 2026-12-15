import type { SheetElement } from "../-components/types";
import { canInsert, type PalettePreset, slotsOf, typeLabel } from "./descriptors";
import { firstLabelIndex, PLACEHOLDER_NAME, slugName } from "./group-field";
import { uniqueName } from "./names";
import {
	getAt,
	getNode,
	type Layout,
	type NodePath,
	parentOf,
	ROOT_SLOT,
} from "./paths";

export type InsertMode = "before" | "after" | "inside";

export interface InsertTarget {
	parentPath: NodePath | null;
	slot: string;
	index: number;
	where: "end" | InsertMode;
	/** The element the insertion is relative to. */
	anchor: SheetElement | undefined;
}

export function describeTarget(target: InsertTarget): string {
	if (!target.anchor) return "Adds to the end of the sheet.";
	const label = nodeLabel(target.anchor);
	if (target.where === "inside") return `Adds inside ${label}.`;
	return `Adds ${target.where} ${label}.`;
}

/** `Section`, `Row`, or `Input "str"` for a named element. */
export function nodeLabel(node: SheetElement): string {
	const name = (node as { name?: unknown }).name;
	const label = typeLabel(node);
	return typeof name === "string" && name !== "" ? `${label} "${name}"` : label;
}

function listLength(layout: Layout, listPath: NodePath): number {
	const list = getAt(layout, listPath);
	return Array.isArray(list) ? list.length : 0;
}

/** The end of `slot` inside the node at `parentPath`. */
export function slotTarget(
	layout: Layout,
	parentPath: NodePath,
	slot: string,
): InsertTarget {
	return {
		parentPath,
		slot,
		index: listLength(layout, [...parentPath, slot]),
		where: "inside",
		anchor: getNode(layout, parentPath),
	};
}

/**
 * Where an insertion relative to the selection lands. With no `mode`: inside
 * the selected block's main slot when it has one, otherwise after it; the end of
 * the sheet with no selection. `before` and `after` put the new block beside the
 * selection, and `inside` forces its main slot (falling back to after).
 */
export function insertTarget(
	layout: Layout,
	selection: NodePath | null,
	mode: InsertMode | null,
): InsertTarget {
	const anchor = selection ? getNode(layout, selection) : undefined;
	const ref = selection ? parentOf(selection) : null;
	if (!selection || !anchor || !ref) {
		return {
			parentPath: null,
			slot: ROOT_SLOT,
			index: listLength(layout, [ROOT_SLOT]),
			where: "end",
			anchor: undefined,
		};
	}
	const [mainSlot] = slotsOf(anchor);
	if ((mode === null || mode === "inside") && mainSlot) {
		return slotTarget(layout, selection, mainSlot.key);
	}
	const where = mode === "before" ? "before" : "after";
	return {
		parentPath: ref.parentPath,
		slot: ref.slot,
		index: where === "before" ? ref.index : ref.index + 1,
		where,
		anchor,
	};
}

export function newNode(
	layout: Layout,
	target: InsertTarget,
	entry: Pick<PalettePreset, "template">,
): SheetElement {
	const group =
		target.parentPath && target.slot === "content"
			? getNode(layout, target.parentPath)
			: undefined;
	const labelSlug = group?.type === "group" ? groupLabelSlug(group) : "";
	return entry.template({
		uniqueName: (base) =>
			uniqueName(
				layout,
				target.parentPath,
				target.slot,
				labelSlug && PLACEHOLDER_NAME.test(base) ? labelSlug : base,
			),
	});
}

// An untouched "Label" says nothing about the field, so it keeps the control's usual base.
function groupLabelSlug(group: SheetElement): string {
	const content = (group as { content?: SheetElement[] }).content ?? [];
	const label = content[firstLabelIndex(group)];
	if (label?.type !== "label" || label.text === "Label") return "";
	return slugName(label.text);
}

export function canInsertEntry(
	layout: Layout,
	target: InsertTarget,
	entry: Pick<PalettePreset, "template">,
): boolean {
	return canInsert(
		layout,
		target.parentPath,
		target.slot,
		newNode(layout, target, entry),
	);
}
