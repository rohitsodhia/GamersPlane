import type { SheetElement, SheetSchema } from "../-components/types";
import { canInsert, rowRemoveButtonPaths } from "./descriptors";
import {
	boundControlIndex,
	firstLabelIndex,
	PLACEHOLDER_NAME,
	slugName,
	withClassToken,
} from "./group-field";
import { namesInScope, nextFreeName, renameCollisions } from "./names";
import {
	getAt,
	getNode,
	isValidPath,
	type Layout,
	type NodePath,
	parentOf,
	ROOT_SLOT,
} from "./paths";
import { isRequiredField } from "./required";

export interface OpResult {
	schema: SheetSchema;
	/** Where the selection should land; `null` when nothing is left to select. */
	selection: NodePath | null;
}

export class TreeOpError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "TreeOpError";
	}
}

const CHILD_KEYS = ["content", "header", "template"] as const;

// Copies only the objects along `path`, so every untouched subtree keeps its identity.
function setIn(node: unknown, path: NodePath, depth: number, value: unknown): unknown {
	if (depth === path.length) return value;
	const segment = path[depth];
	const next = setIn(
		(node as Record<string | number, unknown> | undefined)?.[segment],
		path,
		depth + 1,
		value,
	);
	if (Array.isArray(node)) {
		const copy = node.slice();
		copy[segment as number] = next;
		return copy;
	}
	return { ...(node as object), [segment]: next };
}

function withBase(layout: Layout): SheetSchema {
	const base: Record<string, unknown> =
		layout.schema_version === undefined
			? { schema_version: 1, ...layout }
			: { ...layout };
	if (!Array.isArray(base[ROOT_SLOT])) base[ROOT_SLOT] = [];
	return base as unknown as SheetSchema;
}

function requireNode(layout: Layout, path: NodePath): SheetElement {
	const node = isValidPath(layout, path) ? getNode(layout, path) : undefined;
	if (!node) throw new TreeOpError(`No element at ${JSON.stringify(path)}`);
	return node;
}

function siblingsOf(layout: Layout, path: NodePath) {
	requireNode(layout, path);
	const ref = parentOf(path);
	if (!ref) throw new TreeOpError(`Not an element path: ${JSON.stringify(path)}`);
	const listPath = path.slice(0, -1);
	return { ref, listPath, list: getAt(layout, listPath) as SheetElement[] };
}

function placeAt(
	layout: Layout,
	listPath: NodePath,
	list: readonly SheetElement[],
	index: number,
	node: SheetElement,
): OpResult {
	if (!Number.isInteger(index) || index < 0 || index > list.length) {
		throw new TreeOpError(
			`Index ${index} is out of range for ${JSON.stringify(listPath)}`,
		);
	}
	const next = [...list.slice(0, index), node, ...list.slice(index)];
	return {
		schema: setIn(layout, listPath, 0, next) as SheetSchema,
		selection: [...listPath, index],
	};
}

export function insert(
	layout: Layout,
	parentPath: NodePath | null,
	slot: string,
	index: number,
	node: SheetElement,
): OpResult {
	const base = withBase(layout);
	if (parentPath && !isValidPath(base, parentPath)) {
		throw new TreeOpError(`No element at ${JSON.stringify(parentPath)}`);
	}
	if (!canInsert(base, parentPath, slot, node)) {
		throw new TreeOpError(`A "${node.type}" can't go in "${slot}" here`);
	}
	const listPath = [...(parentPath ?? []), slot];
	const existing = getAt(base, listPath);
	if (existing !== undefined && !Array.isArray(existing)) {
		throw new TreeOpError(`"${slot}" is not a list`);
	}
	const list = (existing as SheetElement[] | undefined) ?? [];
	return placeAt(base, listPath, list, gridRowIndex(list, node, index), node);
}

// The renderer reads a grid's first header, so a header goes first and a row never ahead of it.
function gridRowIndex(
	list: readonly SheetElement[],
	node: SheetElement,
	index: number,
): number {
	if (node.type === "grid_header") return 0;
	if (node.type === "grid_row" && list[0]?.type === "grid_header") {
		return Math.max(index, 1);
	}
	return index;
}

export function remove(layout: Layout, path: NodePath): OpResult {
	const { ref, listPath, list } = siblingsOf(layout, path);
	const next = list.filter((_, i) => i !== ref.index);
	let selection: NodePath | null;
	if (ref.index < next.length) selection = [...listPath, ref.index];
	else if (ref.index > 0) selection = [...listPath, ref.index - 1];
	else selection = ref.parentPath;
	return { schema: setIn(layout, listPath, 0, next) as SheetSchema, selection };
}

/** Moves one step within the same slot. At either end it returns `layout` itself. */
export function move(layout: Layout, path: NodePath, delta: -1 | 1): OpResult {
	const { ref, listPath, list } = siblingsOf(layout, path);
	const target = ref.index + delta;
	if (target < 0 || target >= list.length) {
		return { schema: layout as SheetSchema, selection: path };
	}
	const node = list[ref.index];
	const others = list.filter((_, i) => i !== ref.index);
	if (gridRowIndex(others, node, target) !== target) {
		return { schema: layout as SheetSchema, selection: path };
	}
	const next = list.slice();
	[next[ref.index], next[target]] = [next[target], next[ref.index]];
	return {
		schema: setIn(layout, listPath, 0, next) as SheetSchema,
		selection: [...listPath, target],
	};
}

export function stripIds(node: SheetElement): void {
	delete node.id;
	if (node.type === "template_grid") {
		for (const item of node.items ?? []) delete item.id;
	}
	for (const key of CHILD_KEYS) {
		const children = (node as unknown as Record<string, unknown>)[key];
		if (Array.isArray(children)) {
			for (const child of children as SheetElement[]) stripIds(child);
		}
	}
}

/**
 * Inserts a copy right after the original. Copied `id`s are dropped so the
 * server mints new ones, and any `name` that would collide in the original's
 * scope is renamed (`str` becomes `str_2`). Refs inside the copy still point at
 * the original fields.
 */
export function duplicate(layout: Layout, path: NodePath): OpResult {
	const { ref, listPath, list } = siblingsOf(layout, path);
	if (list[ref.index].type === "grid_header") {
		throw new TreeOpError("A table has only one header");
	}
	const copy = structuredClone(list[ref.index]);
	stripIds(copy);
	renameCollisions([copy], namesInScope(layout, ref.parentPath, ref.slot));
	if (copy.type === "grid_row") {
		const keys = new Set<string>();
		for (const sibling of list) {
			if (sibling.type === "grid_row") keys.add(sibling.key);
		}
		copy.key = nextFreeName(copy.key, keys);
	}
	return placeAt(layout, listPath, list, ref.index + 1, copy);
}

/** Sets `key` on the element at `path`, or removes it when `value` is `undefined`. */
export function setKey(
	layout: Layout,
	path: NodePath,
	key: string,
	value: unknown,
): OpResult {
	const node = requireNode(layout, path);
	if (key === "type") throw new TreeOpError("An element's type can't be changed");
	const record = node as unknown as Record<string, unknown>;
	const unchanged =
		(value === undefined && !(key in record)) || Object.is(record[key], value);
	if (unchanged) return { schema: layout as SheetSchema, selection: path };
	const next =
		value === undefined
			? Object.fromEntries(Object.entries(record).filter(([k]) => k !== key))
			: { ...record, [key]: value };
	return { schema: setIn(layout, path, 0, next) as SheetSchema, selection: path };
}

function requireGroup(layout: Layout, path: NodePath): SheetElement {
	const node = requireNode(layout, path);
	if (node.type !== "group") throw new TreeOpError("Only a group has a label");
	return node;
}

/**
 * Sets the group's first label and lets the bound control's `name` follow it,
 * in one result so a single undo reverts both. The name follows only while it is
 * still the generated one: a placeholder from the Fields presets (`field_2`), or
 * what `nextFreeName(slugName(oldLabel))` would give. A name the author typed
 * matches neither, so it is left alone; there is no stored "auto" flag, which
 * keeps hand-written JSON working. An unusable slug (empty, or starting with a
 * digit) also leaves the name alone, as does a required field (`name`, `notes`).
 * References to the old name aren't updated.
 */
export function renameField(
	layout: Layout,
	groupPath: NodePath,
	label: string,
): OpResult {
	const group = requireGroup(layout, groupPath);
	const content = (group as { content: SheetElement[] }).content;
	const labelIndex = firstLabelIndex(group);
	if (labelIndex < 0) throw new TreeOpError("This group has no label");
	const oldLabel = (content[labelIndex] as { text: string }).text;
	if (oldLabel === label)
		return { schema: layout as SheetSchema, selection: groupPath };

	let schema = setKey(
		layout,
		[...groupPath, "content", labelIndex],
		"text",
		label,
	).schema;
	const controlIndex = boundControlIndex(group);
	const ref = parentOf(groupPath);
	const slug = slugName(label);
	const oldName = (content[controlIndex] as { name?: unknown } | undefined)?.name;
	if (
		controlIndex >= 0 &&
		ref &&
		slug &&
		typeof oldName === "string" &&
		!isRequiredField(layout, [...groupPath, "content", controlIndex])
	) {
		const taken = new Set(namesInScope(layout, ref.parentPath, ref.slot));
		taken.delete(oldName);
		const oldSlug = slugName(oldLabel);
		const generated =
			PLACEHOLDER_NAME.test(oldName) ||
			(oldSlug !== "" && oldName === nextFreeName(oldSlug, taken));
		if (generated) {
			schema = setKey(
				schema,
				[...groupPath, "content", controlIndex],
				"name",
				nextFreeName(slug, taken),
			).schema;
		}
	}
	return { schema, selection: groupPath };
}

/** Edits a `label`'s text; the first label of a group goes through `renameField`. */
export function setLabelText(
	layout: Layout,
	labelPath: NodePath,
	text: string,
): OpResult {
	const ref = parentOf(labelPath);
	const parent = ref?.parentPath ? getNode(layout, ref.parentPath) : undefined;
	if (
		ref?.parentPath &&
		parent?.type === "group" &&
		firstLabelIndex(parent) === ref.index
	) {
		return { ...renameField(layout, ref.parentPath, text), selection: labelPath };
	}
	return setKey(layout, labelPath, "text", text);
}

export function setGroupControlName(
	layout: Layout,
	groupPath: NodePath,
	name: string | undefined,
): OpResult {
	const group = requireGroup(layout, groupPath);
	const index = boundControlIndex(group);
	if (index < 0) throw new TreeOpError("This group has no single field to name");
	const result = setKey(layout, [...groupPath, "content", index], "name", name);
	return { ...result, selection: groupPath };
}

export function setStacked(
	layout: Layout,
	groupPath: NodePath,
	stacked: boolean,
): OpResult {
	const group = requireGroup(layout, groupPath);
	return setKey(
		layout,
		groupPath,
		"class",
		withClassToken((group as { class?: string }).class, "stacked", stacked),
	);
}

/** Adds a remove button to a repeater's row template, or removes every one it has. */
export function setRowRemoveButton(
	layout: Layout,
	repeaterPath: NodePath,
	on: boolean,
): OpResult {
	const repeater = requireNode(layout, repeaterPath);
	if (repeater.type !== "repeater")
		throw new TreeOpError("Only repeating rows have one");
	const existing = rowRemoveButtonPaths(repeater);
	let result: OpResult = { schema: layout as SheetSchema, selection: repeaterPath };
	if (on) {
		if (existing.length > 0) return result;
		return {
			...insert(layout, repeaterPath, "content", repeater.content?.length ?? 0, {
				type: "button",
				label: "×",
				on_click: { row: "remove" },
			}),
			selection: repeaterPath,
		};
	}
	// Last first, so earlier paths stay valid as siblings shift.
	for (const relative of [...existing].reverse()) {
		result = remove(result.schema, [...repeaterPath, ...relative]);
	}
	return { ...result, selection: repeaterPath };
}
