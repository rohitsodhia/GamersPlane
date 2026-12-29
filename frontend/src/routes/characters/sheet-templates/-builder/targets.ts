import { type NodePath, ROOT_SLOT } from "../-components/node-path";
import type { SheetElement } from "../-components/types";
import { type PalettePreset, typeLabel } from "./descriptors";
import { firstLabelIndex, PLACEHOLDER_NAME, slugName } from "./group-field";
import { type ScopeOwner, uniqueName, uniqueRowKey } from "./names";
import { getAt, getNode, type Layout, parentOf } from "./paths";
import { type Axis, canOffer, slotAxis, slotsOf } from "./placement";
import type { RenameSummary } from "./rename-refs";
import { requiredLoss } from "./required";
import {
	canDuplicate,
	canInsertBefore,
	type MoveResult,
	move,
	remove,
	stripIds,
} from "./tree-ops";

export type InsertMode = "before" | "after" | "inside";

export interface InsertTarget {
	parentPath: NodePath | null;
	slot: string;
	index: number;
	where: "end" | InsertMode;
	anchor: SheetElement | undefined;
	/** Which way the slot being inserted into lays out. */
	axis: Axis;
}

interface InsertWording {
	glyph: string;
	label: string;
	verb: string;
}

/** The button glyph, accessible label, and note wording for an insert mode. */
function insertWording(axis: Axis, mode: InsertMode): InsertWording {
	if (mode === "inside") return { glyph: "↳+", label: "Add inside", verb: "inside" };
	if (axis === "horizontal") {
		return mode === "before"
			? { glyph: "←+", label: "Insert left", verb: "left of" }
			: { glyph: "→+", label: "Insert right", verb: "right of" };
	}
	return mode === "before"
		? { glyph: "↑+", label: "Insert before", verb: "before" }
		: { glyph: "↓+", label: "Insert after", verb: "after" };
}

const INSIDE_LABELS: Partial<Record<string, string>> = {
	template_grid: "Add column",
	grid: "Add row",
	grid_row: "Add cell",
	grid_header: "Add cell",
	group: "Add field",
};

/** The pane's inside-add button label, named for what the container's main slot holds. */
export function insideLabel(node: SheetElement): string {
	return INSIDE_LABELS[node.type] ?? "Add inside";
}

export interface BlockActions {
	/** Only the insertions the block allows, in `before`, `after`, `inside` order. */
	inserts: { mode: InsertMode; glyph: string; label: string }[];
	moves: { delta: -1 | 1; label: string; enabled: boolean }[];
	sideBySide: boolean;
	canDuplicate: boolean;
	/** Why Delete is unavailable, or `null` when it is. */
	deleteBlock: string | null;
	canSelectParent: boolean;
}

/** What can be done with the block at `path`, and what each action is called. */
export function blockActions(layout: Layout, path: NodePath): BlockActions | null {
	const node = getNode(layout, path);
	const ref = parentOf(path);
	if (!node || !ref) return null;
	const axis = slotAxis(layout, ref.parentPath, ref.slot);

	const modes: InsertMode[] = ["after"];
	if (canInsertBefore(layout, path)) modes.unshift("before");
	if (slotsOf(node).length > 0) modes.push("inside");

	const sideBySide = axis === "horizontal";
	const [back, forward] = sideBySide
		? ["Move left", "Move right"]
		: ["Move up", "Move down"];
	const canMove = (delta: -1 | 1) => move(layout, path, delta).schema !== layout;

	return {
		inserts: modes.map((mode) => {
			const { glyph, label } = insertWording(axis, mode);
			return { mode, glyph, label: mode === "inside" ? insideLabel(node) : label };
		}),
		moves: [
			{ delta: -1, label: back, enabled: canMove(-1) },
			{ delta: 1, label: forward, enabled: canMove(1) },
		],
		sideBySide,
		canDuplicate: canDuplicate(node),
		deleteBlock: requiredLoss(layout, remove(layout, path).schema),
		canSelectParent: ref.parentPath !== null,
	};
}

export function describeTarget(target: InsertTarget): string {
	if (!target.anchor || target.where === "end")
		return "Adds to the end of the template.";
	const label = nodeLabel(target.anchor);
	return `Adds ${insertWording(target.axis, target.where).verb} ${label}.`;
}

/** `Section`, `Row`, or `Input "str"` for a named element. */
export function nodeLabel(node: SheetElement): string {
	const name = (node as { name?: unknown }).name;
	const label = typeLabel(node);
	return typeof name === "string" && name !== "" ? `${label} "${name}"` : label;
}

const SCOPE_PHRASES: Record<ScopeOwner, { into: string; outOf: string }> = {
	repeater: { into: "into repeating rows", outOf: "out of repeating rows" },
	template_grid: { into: "into a table's rows", outOf: "out of a table" },
	grid_row: { into: "into a table row", outOf: "out of a table" },
};

const list = new Intl.ListFormat("en");

/** What to tell the author about a move of `node`, if it did more than move. */
export function moveNotice(node: SheetElement, result: MoveResult): string | null {
	const { valuesLeft, renamed } = result;
	const sentences: string[] = [];
	const label = nodeLabel(node);
	if (valuesLeft) {
		let where = "to another table";
		if (node.type !== "grid_row") {
			if (valuesLeft.to) where = SCOPE_PHRASES[valuesLeft.to].into;
			else if (valuesLeft.from) where = SCOPE_PHRASES[valuesLeft.from].outOf;
		}
		const isField =
			node.type !== "collapsible" &&
			typeof (node as { name?: unknown }).name === "string";
		sentences.push(
			`Moved ${label} ${where}. Values already saved for ${isField ? "it" : "its fields"} won't carry over, and formulas that refer to ${isField ? "it" : "them"} may need updating.`,
		);
	} else if (renamed.length > 0) {
		sentences.push(`Moved ${label}.`);
	}
	if (renamed.length > 0) {
		const changes = renamed.map(({ from, to }) => `"${from}" to "${to}"`);
		sentences.push(`Renamed ${list.format(changes)}.`);
	}
	return sentences.length > 0 ? sentences.join(" ") : null;
}

const MAX_NAMED_BLOCKS = 3;

/** What to tell the author about the references a rename had. */
export function renameNotice(summary: RenameSummary): string {
	const { from, to, updated, options, missed } = summary;
	const count = updated === 1 ? "1 reference" : `${updated} references`;
	const sentences = [
		updated > 0
			? `Renamed "${from}" to "${to}" and updated ${count}.`
			: `Renamed "${from}" to "${to}".`,
	];
	if (options) {
		sentences.push(
			"Characters who had picked the old option will need to pick it again after upgrading.",
		);
	}
	if (missed.length > 0) {
		const blocks = [...new Set(missed.map(nodeLabel))];
		const more = blocks.length - MAX_NAMED_BLOCKS;
		const named =
			more > 0 ? [...blocks.slice(0, MAX_NAMED_BLOCKS), `${more} more`] : blocks;
		sentences.push(
			`Some references couldn't be updated in ${list.format(named)}. Update them in the Code tab.`,
		);
	}
	return sentences.join(" ");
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
		axis: slotAxis(layout, parentPath, slot),
	};
}

/**
 * Where an insertion relative to the selection lands. With no `mode`: inside
 * the selected block's main slot when it has one, otherwise after it; the end of
 * the template with no selection. `before` and `after` put the new block beside the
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
			axis: "vertical",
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
		axis: slotAxis(layout, ref.parentPath, ref.slot),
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
	const grid = group?.type === "grid" ? group : undefined;
	return entry.template({
		uniqueRowKey: () => uniqueRowKey(grid?.content ?? []),
		rowCells: () => {
			const source =
				target.anchor?.type === "grid_row" ? target.anchor : lastRow(grid?.content);
			if (!source) return undefined;
			const copy = structuredClone(source.content);
			for (const cell of copy) stripIds(cell);
			return copy;
		},
		uniqueName: (base) =>
			uniqueName(
				layout,
				target.parentPath,
				target.slot,
				labelSlug && PLACEHOLDER_NAME.test(base) ? labelSlug : base,
			),
	});
}

function lastRow(content: readonly SheetElement[] | undefined) {
	return content?.filter((child) => child.type === "grid_row").at(-1);
}

// An untouched "Label" says nothing about the field, so it keeps the control's usual base.
function groupLabelSlug(group: SheetElement): string {
	const content = (group as { content?: SheetElement[] }).content ?? [];
	const label = content[firstLabelIndex(group)];
	if (label?.type !== "label" || typeof label.text !== "string") return "";
	return label.text === "Label" ? "" : slugName(label.text);
}

export function canInsertEntry(
	layout: Layout,
	target: InsertTarget,
	entry: Pick<PalettePreset, "template">,
): boolean {
	return canOffer(
		layout,
		target.parentPath,
		target.slot,
		newNode(layout, target, entry),
	);
}
