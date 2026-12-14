import type { SheetElement } from "../-components/types";
import {
	canInsert,
	DESCRIPTORS,
	descriptorFor,
	type ElementType,
	slotsOf,
} from "./descriptors";
import { uniqueName } from "./names";
import {
	getAt,
	getNode,
	type Layout,
	type NodePath,
	parentOf,
	ROOT_SLOT,
} from "./paths";

export type InsertMode = "before" | "after";

export interface InsertTarget {
	parentPath: NodePath | null;
	slot: string;
	index: number;
	where: "end" | "inside" | InsertMode;
	/** The selected element the insertion is relative to. */
	anchor: SheetElement | undefined;
}

/** `Section`, or `Input "str"` for a named element. */
export function nodeLabel(node: SheetElement): string {
	const name = (node as { name?: unknown }).name;
	const label = descriptorFor(node).label;
	return typeof name === "string" && name !== "" ? `${label} "${name}"` : label;
}

function listLength(layout: Layout, listPath: NodePath): number {
	const list = getAt(layout, listPath);
	return Array.isArray(list) ? list.length : 0;
}

/**
 * Where a palette insertion lands: inside the selected block's main slot when
 * it has one, otherwise after it; the end of the sheet with no selection.
 * `mode` overrides that to put the new block before or after the selection.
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
	if (mode === null && mainSlot) {
		return {
			parentPath: selection,
			slot: mainSlot.key,
			index: listLength(layout, [...selection, mainSlot.key]),
			where: "inside",
			anchor,
		};
	}
	const where = mode ?? "after";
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
	type: ElementType,
): SheetElement {
	return DESCRIPTORS[type].template({
		uniqueName: (base) => uniqueName(layout, target.parentPath, target.slot, base),
	});
}

export function canInsertType(
	layout: Layout,
	target: InsertTarget,
	type: ElementType,
): boolean {
	return canInsert(
		layout,
		target.parentPath,
		target.slot,
		newNode(layout, target, type),
	);
}
