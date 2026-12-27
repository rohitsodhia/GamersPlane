import { sameScopeChildren, scopeKeysFor } from "../-components/scope-keys";
import type { SheetElement } from "../-components/types";
import {
	getAt,
	getNode,
	type Layout,
	type NodePath,
	outerLists,
	ROOT_SLOT,
} from "./paths";

// A repeater's template and a table's row cells each get their own value scope.
function startsOwnScope(ownerType: string, slot: string | number): boolean {
	return (
		(ownerType === "repeater" && slot === "content") ||
		(ownerType === "template_grid" && slot === "template") ||
		(ownerType === "grid_row" && slot === "content")
	);
}

/** The list whose value scope contains the list at `listPath`. */
function scopeRootList(layout: Layout, listPath: NodePath): NodePath {
	for (const list of outerLists(listPath)) {
		const owner = getNode(layout, list.slice(0, -1));
		if (owner && startsOwnScope(owner.type, list[list.length - 1])) return list;
	}
	return [ROOT_SLOT];
}

function collectCollapsibleNames(
	nodes: readonly SheetElement[],
	out: Set<string>,
): void {
	for (const node of nodes) {
		if (node.type === "collapsible" && typeof node.name === "string") {
			out.add(node.name);
		}
		for (const children of sameScopeChildren(node)) {
			collectCollapsibleNames(children, out);
		}
	}
}

function listIn(layout: Layout, path: NodePath): readonly SheetElement[] {
	const value = getAt(layout, path);
	return Array.isArray(value) ? (value as SheetElement[]) : [];
}

/**
 * Every `name` already taken in the value scope that a node inserted into
 * `parentPath`'s `slot` would join. Collapsible names count too: a toggle finds
 * its collapsible by name within the scope.
 */
export function namesInScope(
	layout: Layout,
	parentPath: NodePath | null,
	slot: string,
): Set<string> {
	const rootList = scopeRootList(layout, [...(parentPath ?? []), slot]);
	const nodes = listIn(layout, rootList);
	const names = new Set(scopeKeysFor(nodes, { quiet: true }).keys());
	collectCollapsibleNames(nodes, names);
	return names;
}

/** `base` if free, else the first of `<stem>_2`, `<stem>_3`, … that is. */
export function nextFreeName(base: string, taken: ReadonlySet<string>): string {
	if (!taken.has(base)) return base;
	const stem = base.replace(/_\d+$/, "");
	for (let n = 2; ; n++) {
		const candidate = `${stem}_${n}`;
		if (!taken.has(candidate)) return candidate;
	}
}

export function uniqueName(
	layout: Layout,
	parentPath: NodePath | null,
	slot: string,
	base: string,
): string {
	return nextFreeName(base, namesInScope(layout, parentPath, slot));
}

/** The first of `row_1`, `row_2`, ... not used as a key by a `grid_row` in `content`. */
export function uniqueRowKey(content: readonly SheetElement[]): string {
	const taken = new Set<string>();
	for (const node of content) {
		if (node.type === "grid_row") taken.add(node.key);
	}
	return nextFreeName("row_1", taken);
}

function holdsScopeName(node: SheetElement): node is SheetElement & { name: string } {
	if (typeof (node as { name?: unknown }).name !== "string") return false;
	return node.type === "text" ? node.formula != null : true;
}

/**
 * Renames, in place, every name in `nodes` that collides with `taken` (which it
 * extends). Only the scope `nodes` joins is touched: a copied repeater's or
 * grid's rows keep their own names, since those are a scope of their own.
 */
export function renameCollisions(nodes: SheetElement[], taken: Set<string>): void {
	for (const node of nodes) {
		if (holdsScopeName(node)) {
			node.name = nextFreeName(node.name, taken);
			taken.add(node.name);
		}
		for (const children of sameScopeChildren(node)) {
			renameCollisions(children, taken);
		}
	}
}
