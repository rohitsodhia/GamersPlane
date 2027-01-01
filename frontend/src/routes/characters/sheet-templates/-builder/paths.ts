import { childFlow, type Flow } from "../-components/group-layout";
import { type NodePath, type PathSegment, ROOT_SLOT } from "../-components/node-path";
import type { SheetElement, SheetSchema } from "../-components/types";

/** A layout as the builder may receive it: `{}` and half-written documents included. */
export type Layout = Partial<SheetSchema>;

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

/**
 * `node` with `value` at `path`. Copies only the objects along `path`, so every
 * untouched subtree keeps its identity.
 */
export function setIn(node: unknown, path: NodePath, value: unknown): unknown {
	if (path.length === 0) return value;
	const [segment, ...rest] = path;
	const next = setIn(
		(node as Record<PathSegment, unknown> | undefined)?.[segment],
		rest,
		value,
	);
	if (Array.isArray(node)) {
		const copy = node.slice();
		copy[segment as number] = next;
		return copy;
	}
	return { ...(node as object), [segment]: next };
}

export function parentOf(path: NodePath): ParentRef | null {
	if (path.length < 2 || path.length % 2 !== 0) return null;
	const slot = path[path.length - 2];
	const index = path[path.length - 1];
	if (typeof slot !== "string" || typeof index !== "number") return null;
	const parentPath = path.length === 2 ? null : path.slice(0, -2);
	return { parentPath, slot, index };
}

/** How the node at `path` is placed, as the renderer works it out. */
export function flowAt(layout: Layout, path: NodePath): Flow {
	const ref = parentOf(path);
	if (!ref?.parentPath) return "column";
	const parent = getNode(layout, ref.parentPath);
	if (!parent) return "column";
	if (ref.slot === "header") return "cell";
	return childFlow(parent, flowAt(layout, ref.parentPath));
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
