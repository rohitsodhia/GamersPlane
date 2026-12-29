import type { SheetElement, SheetSchema } from "../-components/types";

export type PathSegment = string | number;

/**
 * JSON path to an element, as alternating slot keys and indexes from the layout
 * root: `["elements", 0, "content", 2]`. A path to a slot's array (a "list
 * path") is the same without the trailing index.
 */
export type NodePath = readonly PathSegment[];

/** A layout as the builder may receive it: `{}` and half-written documents included. */
export type Layout = Partial<SheetSchema>;

export const ROOT_SLOT = "elements";

/** The keys of an element that can hold child elements. */
export const CHILD_KEYS = ["content", "header", "template"] as const;

export interface ParentRef {
	/** `null` when the node sits directly in the root `elements` array. */
	parentPath: NodePath | null;
	slot: string;
	index: number;
}

export function getAt(layout: unknown, path: NodePath): unknown {
	let current: unknown = layout;
	for (const segment of path) {
		if (current == null || typeof current !== "object") return undefined;
		if (Array.isArray(current) !== (typeof segment === "number")) return undefined;
		if (!Object.hasOwn(current, segment)) return undefined;
		current = (current as Record<PathSegment, unknown>)[segment];
	}
	return current;
}

export function getNode(layout: Layout, path: NodePath): SheetElement | undefined {
	const value = getAt(layout, path);
	if (value == null || typeof value !== "object" || Array.isArray(value)) {
		return undefined;
	}
	return typeof (value as { type?: unknown }).type === "string"
		? (value as SheetElement)
		: undefined;
}

export function parentOf(path: NodePath): ParentRef | null {
	if (path.length < 2 || path.length % 2 !== 0) return null;
	const slot = path[path.length - 2];
	const index = path[path.length - 1];
	if (typeof slot !== "string" || typeof index !== "number") return null;
	const parentPath = path.length === 2 ? null : path.slice(0, -2);
	return { parentPath, slot, index };
}

/** Element paths from the outermost ancestor down to `path`'s parent. */
export function ancestorsOf(path: NodePath): NodePath[] {
	const ancestors: NodePath[] = [];
	for (let end = 2; end < path.length; end += 2) {
		ancestors.push(path.slice(0, end));
	}
	return ancestors;
}

/**
 * `listPath` followed by each enclosing list, innermost first, ending at the
 * root `elements` array.
 */
export function outerLists(listPath: NodePath): NodePath[] {
	const lists: NodePath[] = [];
	let list = listPath;
	while (list.length > 0) {
		lists.push(list);
		list = list.slice(0, -2);
	}
	return lists;
}

/** Stable string for DOM attributes and React keys. */
export function pathKey(path: NodePath): string {
	return path.join(".");
}

export function isValidPath(layout: Layout, path: NodePath): boolean {
	if (path.length < 2 || path.length % 2 !== 0 || path[0] !== ROOT_SLOT) {
		return false;
	}
	for (let i = 0; i < path.length; i += 2) {
		if (typeof path[i] !== "string" || typeof path[i + 1] !== "number") {
			return false;
		}
	}
	return getNode(layout, path) !== undefined;
}
