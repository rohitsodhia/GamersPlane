import type { SheetElement, SheetSchema } from "../-components/types";
import { canInsert } from "./descriptors";
import { namesInScope, renameCollisions } from "./names";
import {
	getAt,
	getNode,
	isValidPath,
	type Layout,
	type NodePath,
	parentOf,
	ROOT_SLOT,
} from "./paths";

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

const CHILD_KEYS = ["content", "header", "row"] as const;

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
	return placeAt(
		base,
		listPath,
		(existing as SheetElement[] | undefined) ?? [],
		index,
		node,
	);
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
	const next = list.slice();
	[next[ref.index], next[target]] = [next[target], next[ref.index]];
	return {
		schema: setIn(layout, listPath, 0, next) as SheetSchema,
		selection: [...listPath, target],
	};
}

function stripIds(node: SheetElement): void {
	delete node.id;
	if (node.type === "grid") {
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
	const copy = structuredClone(list[ref.index]);
	stripIds(copy);
	renameCollisions([copy], namesInScope(layout, ref.parentPath, ref.slot));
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
