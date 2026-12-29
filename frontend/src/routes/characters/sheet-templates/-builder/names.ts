import { type NodePath, ROOT_SLOT } from "../-components/node-path";
import { sameScopeChildren, scopeKeysFor } from "../-components/scope-keys";
import type { SheetElement } from "../-components/types";
import { getAt, getNode, type Layout, outerLists } from "./paths";

/** The element types that hold values apart from the scope around them. */
export type ScopeOwner = "repeater" | "template_grid" | "grid_row";

// A repeater's template and a table's row cells each get their own value scope.
function ownScope(ownerType: string, slot: string | number): ScopeOwner | null {
	if (ownerType === "repeater" && slot === "content") return ownerType;
	if (ownerType === "template_grid" && slot === "template") return ownerType;
	if (ownerType === "grid_row" && slot === "content") return ownerType;
	return null;
}

export interface Scope {
	/** The list the value scope starts at. */
	list: NodePath;
	/** `null` for the root of the sheet. */
	owner: ScopeOwner | null;
}

/** The value scope that contains the list at `listPath`. */
export function scopeOf(layout: Layout, listPath: NodePath): Scope {
	for (const list of outerLists(listPath)) {
		const node = getNode(layout, list.slice(0, -1));
		const owner = node && ownScope(node.type, list[list.length - 1]);
		if (owner) return { list, owner };
	}
	return { list: [ROOT_SLOT], owner: null };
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
	const { list } = scopeOf(layout, [...(parentPath ?? []), slot]);
	const nodes = listIn(layout, list);
	const names = new Set(scopeKeysFor(nodes, { quiet: true }).keys());
	collectCollapsibleNames(nodes, names);
	return names;
}

const WORD_CHARS = /^[A-Za-z0-9_]+$/;
const CHARS_MESSAGE = "Use only letters, numbers, and underscores.";

/** `true` and `false` are literals in formulas, so no field can be called either. */
const RESERVED_NAMES: ReadonlySet<string> = new Set(["true", "false"]);

/** Why `raw` can't be a field's `name`, or `null` when it can. */
export function nameError(raw: string): string | null {
	if (!WORD_CHARS.test(raw)) return CHARS_MESSAGE;
	if (!/^[A-Za-z]/.test(raw)) return "Start the name with a letter.";
	if (RESERVED_NAMES.has(raw)) return `"${raw}" is reserved. Choose another name.`;
	return null;
}

/** Why `raw` can't be a row's `key`, or `null` when it can. */
export function keyError(raw: string): string | null {
	return WORD_CHARS.test(raw) ? null : CHARS_MESSAGE;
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

/** The keys used by the `grid_row`s in `content`. */
export function rowKeys(content: readonly SheetElement[]): Set<string> {
	const keys = new Set<string>();
	for (const node of content) {
		if (node.type === "grid_row") keys.add(node.key);
	}
	return keys;
}

/** The first of `row_1`, `row_2`, ... not used as a key by a `grid_row` in `content`. */
export function uniqueRowKey(content: readonly SheetElement[]): string {
	return nextFreeName("row_1", rowKeys(content));
}

function holdsScopeName(node: SheetElement): node is SheetElement & { name: string } {
	if (typeof (node as { name?: unknown }).name !== "string") return false;
	return node.type === "text" ? node.formula != null : true;
}

export interface Rename {
	from: string;
	to: string;
}

/**
 * Renames, in place, every name in `nodes` that collides with `taken` (which it
 * extends) or with an earlier node of its kind, and returns what it renamed. A
 * collapsible and a field may share a name. Only the scope `nodes` joins is
 * touched: a copied repeater's or grid's rows keep their own names, since those
 * are a scope of their own. A toggle in `nodes` follows its collapsible.
 */
export function renameCollisions(nodes: SheetElement[], taken: Set<string>): Rename[] {
	// A field may share a collapsible's name, so `renamed` can't say which one a
	// toggle means.
	const collapsibles = new Map<string, string>();
	const claimed: Claimed = {
		destination: new Set(taken),
		fields: new Set(),
		collapsibles: new Set(),
	};
	const renamed = renameNames(nodes, taken, claimed, collapsibles);
	retargetToggles(nodes, collapsibles);
	return renamed;
}

/** The names a moved node can collide with. */
interface Claimed {
	destination: ReadonlySet<string>;
	fields: Set<string>;
	collapsibles: Set<string>;
}

function renameNames(
	nodes: SheetElement[],
	taken: Set<string>,
	claimed: Claimed,
	collapsibles: Map<string, string>,
): Rename[] {
	const renamed: Rename[] = [];
	for (const node of nodes) {
		if (holdsScopeName(node)) {
			const from = node.name;
			const ownKind =
				node.type === "collapsible" ? claimed.collapsibles : claimed.fields;
			if (claimed.destination.has(from) || ownKind.has(from)) {
				node.name = nextFreeName(from, taken);
			}
			ownKind.add(node.name);
			taken.add(node.name);
			if (node.name !== from) renamed.push({ from, to: node.name });
			if (node.type === "collapsible" && !collapsibles.has(from)) {
				collapsibles.set(from, node.name);
			}
		}
		for (const children of sameScopeChildren(node)) {
			renamed.push(...renameNames(children, taken, claimed, collapsibles));
		}
	}
	return renamed;
}

function retargetToggles(
	nodes: SheetElement[],
	collapsibles: ReadonlyMap<string, string>,
): void {
	for (const node of nodes) {
		if (node.type === "collapsible-toggle") {
			node.target = collapsibles.get(node.target) ?? node.target;
		}
		for (const children of sameScopeChildren(node)) {
			retargetToggles(children, collapsibles);
		}
	}
}
