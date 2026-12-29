// Values are stored by id, not name, so renaming a field in the sheet doesn't
// orphan what characters already typed into it. Authors (and formulas,
// `on_click.set`, component bindings) still address fields by `name`; this map
// is the one place a name becomes a store key.
//
// A scope is the root of the sheet, one repeater row template, or one grid row.
// Its fields are the value-bearing nodes reachable without crossing into a
// nested repeater's rows or grid's rows — a `repeater` / `grid` /
// `template_grid` itself is a field of the enclosing scope (it owns one array /
// object there), but its row fields belong to the row's own scope.

import { CONTROL_TYPES } from "./control-types";
import type { GridElement, SheetElement, TemplateGridElement } from "./types";

export interface GridRowEntry {
	id: string;
	scope: ScopeKeys;
}

export type FieldEntry =
	| { kind: "value"; id: string; node: SheetElement }
	| { kind: "repeater"; id: string }
	| {
			kind: "grid";
			id: string;
			node: GridElement | TemplateGridElement;
			rows: ReadonlyMap<string, GridRowEntry>;
	  };

export type ScopeKeys = ReadonlyMap<string, FieldEntry>;

function isValueNode(node: SheetElement): node is SheetElement & { name: string } {
	if (typeof (node as { name?: unknown }).name !== "string") return false;
	if (CONTROL_TYPES.has(node.type)) return true;
	if (isGridNode(node) || node.type === "repeater") return true;
	return node.type === "text" && node.formula != null;
}

export interface GridRowNodes {
	key: string;
	id: string;
	nodes: readonly SheetElement[];
}

export function isGridNode(
	node: SheetElement,
): node is GridElement | TemplateGridElement {
	return node.type === "grid" || node.type === "template_grid";
}

// A layout the API accepts can still hold anything where a node or a child list
// belongs, and these walks run outside every block's error boundary.
export function isNode(value: unknown): value is SheetElement {
	return typeof value === "object" && value !== null;
}

/**
 * `value` as a node list: the same array (the scope cache is keyed on it), or an
 * empty one. Entries still need `isNode`.
 */
export function nodeList<T = SheetElement>(value: unknown): T[] {
	return Array.isArray(value) ? (value as T[]) : (NO_NODES as unknown as T[]);
}

export function gridRowNodes(node: GridElement | TemplateGridElement): GridRowNodes[] {
	if (node.type === "template_grid") {
		return nodeList<NonNullable<typeof node.items>[number]>(node.items)
			.filter(isNode)
			.map((item) => ({
				key: item.key,
				id: item.id || item.key,
				nodes: nodeList(node.template),
			}));
	}
	const rows: GridRowNodes[] = [];
	for (const c of nodeList(node.content)) {
		if (isNode(c) && c.type === "grid_row") {
			rows.push({ key: c.key, id: c.id || c.key, nodes: nodeList(c.content) });
		}
	}
	return rows;
}

function gridRows(
	node: GridElement | TemplateGridElement,
	quiet: boolean,
): Map<string, GridRowEntry> {
	const rows = new Map<string, GridRowEntry>();
	for (const row of gridRowNodes(node)) {
		rows.set(row.key, { id: row.id, scope: scopeKeysFor(row.nodes, { quiet }) });
	}
	return rows;
}

function fieldEntry(
	node: SheetElement & { name: string },
	id: string,
	quiet: boolean,
): FieldEntry {
	if (node.type === "repeater") return { kind: "repeater", id };
	if (isGridNode(node)) {
		return { kind: "grid", id, node, rows: gridRows(node, quiet) };
	}
	return { kind: "value", id, node };
}

/**
 * Child node lists that render in the SAME scope as `node`. A repeater's rows
 * and a grid's rows are their own scopes, so only their headers (rendered
 * once, outside any row) stay in this one.
 */
export function sameScopeChildren(node: SheetElement): SheetElement[][] {
	if (node.type === "repeater" || node.type === "template_grid") {
		return [nodeList(node.header)];
	}
	if (node.type === "grid") {
		const lists: SheetElement[][] = [];
		for (const c of nodeList(node.content)) {
			if (isNode(c) && c.type === "grid_header") lists.push(nodeList(c.content));
		}
		return lists;
	}
	const content = (node as { content?: unknown }).content;
	return Array.isArray(content) ? [content as SheetElement[]] : [];
}

function collect(
	nodes: readonly SheetElement[],
	keys: Map<string, FieldEntry>,
	quiet: boolean,
): void {
	for (const node of nodes) {
		if (!isNode(node)) continue;
		if (isValueNode(node)) {
			if (keys.has(node.name)) {
				if (import.meta.env.DEV) {
					console.warn(
						`[sheet] duplicate field name "${node.name}" in one scope; the first one wins`,
					);
				}
			} else {
				if (!node.id && import.meta.env.DEV && !quiet) {
					console.warn(
						`[sheet] field "${node.name}" has no id; storing its value under its name`,
					);
				}
				keys.set(node.name, fieldEntry(node, node.id || node.name, quiet));
			}
		}
		for (const children of sameScopeChildren(node)) collect(children, keys, quiet);
	}
}

const NO_NODES: readonly SheetElement[] = [];

// Keyed on the template array itself: schema nodes are stable for as long as
// the schema is, so every row of a repeater / grid shares one map, and the map
// (a context value) keeps its identity across renders.
const cache = new WeakMap<readonly SheetElement[], ScopeKeys>();

/**
 * `quiet` silences the missing-id warning, for callers that inspect layouts
 * whose nodes have no ids yet (the builder). Warnings fire only when the map is
 * first built, so a cached map never warns again either way.
 */
export function scopeKeysFor(
	nodes: readonly SheetElement[],
	{ quiet = false }: { quiet?: boolean } = {},
): ScopeKeys {
	const list = nodeList(nodes);
	let keys = cache.get(list);
	if (keys == null) {
		const built = new Map<string, FieldEntry>();
		collect(list, built, quiet);
		keys = built;
		cache.set(list, keys);
	}
	return keys;
}

export function storeKey(keys: ScopeKeys, name: string): string {
	return keys.get(name)?.id ?? name;
}
