import { type NodePath, pathKey, ROOT_SLOT } from "../-components/node-path";
import type { SheetElement } from "../-components/types";
import { DESCRIPTORS, typeLabel } from "./descriptors";
import { boundControlIndex } from "./group-field";
import { ancestorsOf, getAt, getNode, type Layout } from "./paths";
import { slotsOf } from "./placement";
import type { Problem } from "./problems";
import { collectRequired, REQUIRED_NAMES } from "./required";

export interface LayerRow {
	/** `pathKey(path)`; node paths end in an index and slot paths in a slot name. */
	key: string;
	/** The element's path, or the list path of a slot. */
	path: NodePath;
	kind: "node" | "slot";
	label: string;
	selectable: boolean;
	required: boolean;
	children: LayerRow[];
}

/** A change to the indexes of one list, or of two for a move between them. */
export type ListChange =
	| { type: "insert" | "remove"; path: NodePath }
	/** `to` is where the element at `path` ends up, counting after it has left. */
	| { type: "move"; path: NodePath; to: NodePath };

const isElement = (value: unknown): value is SheetElement =>
	typeof value === "object" &&
	value !== null &&
	typeof (value as { type?: unknown }).type === "string";

const childrenOf = (node: SheetElement, key: string): unknown[] => {
	const value = (node as unknown as Record<string, unknown>)[key];
	return Array.isArray(value) ? value : [];
};

const textOf = (value: unknown): string =>
	typeof value === "string" ? value.trim() : "";

// A layout typed in the Code tab can hold types the builder has no descriptor for.
const isKnown = (node: SheetElement) => Object.hasOwn(DESCRIPTORS, node.type);

function labelDetail(node: SheetElement): string {
	const record = node as unknown as Record<string, unknown>;
	const name = textOf(record["name"]);
	if (name) return name;
	const firstChildText = (type: SheetElement["type"]) => {
		const child = childrenOf(node, "content")
			.filter(isElement)
			.find((candidate) => candidate.type === type);
		return textOf((child as { text?: unknown } | undefined)?.text);
	};
	switch (node.type) {
		case "header":
		case "label":
		case "text":
			return textOf(record["text"]);
		case "group":
			return firstChildText("label");
		case "grid_row":
			return textOf(record["key"]);
		case "section":
			return firstChildText("header");
		default:
			return "";
	}
}

/** The block's type plus whatever best tells it apart, such as `Section · Abilities`. */
export function layerLabel(node: SheetElement): string {
	const type = isKnown(node) ? typeLabel(node) : node.type;
	const detail = labelDetail(node);
	return detail ? `${type} · ${detail}` : type;
}

export function layerTree(layout: Layout): LayerRow[] {
	const found = collectRequired(layout);
	const requiredKeys = new Set(
		REQUIRED_NAMES.flatMap((name) => found[name].matches.map(pathKey)),
	);

	const isRequired = (node: SheetElement, path: NodePath) => {
		if (requiredKeys.has(pathKey(path))) return true;
		if (node.type !== "group" || !childrenOf(node, "content").every(isElement)) {
			return false;
		}
		const index = boundControlIndex(node);
		return index >= 0 && requiredKeys.has(pathKey([...path, "content", index]));
	};

	const rowsOf = (list: unknown[], listPath: NodePath): LayerRow[] =>
		list.flatMap((child, index) =>
			isElement(child) ? [nodeRow(child, [...listPath, index])] : [],
		);

	const nodeRow = (node: SheetElement, path: NodePath): LayerRow => {
		const slots = isKnown(node) ? slotsOf(node) : [];
		const slotRows = slots.map((slot): LayerRow => {
			const listPath = [...path, slot.key];
			return {
				key: pathKey(listPath),
				path: listPath,
				kind: "slot",
				label: slot.label,
				selectable: false,
				required: false,
				children: rowsOf(childrenOf(node, slot.key), listPath),
			};
		});
		return {
			key: pathKey(path),
			path,
			kind: "node",
			label: layerLabel(node),
			selectable: isKnown(node),
			required: isRequired(node, path),
			children:
				slotRows.length > 1 ? slotRows : slotRows.flatMap((row) => row.children),
		};
	};

	const root = layout[ROOT_SLOT];
	return rowsOf(Array.isArray(root) ? root : [], [ROOT_SLOT]);
}

export interface RowProblems {
	own: Problem[];
	/** Those of every row beneath, which a closed row hides. */
	inside: Problem[];
}

/** The problems of each row that has any, its own or hidden ones, by row key. */
export function rowProblems(
	rows: readonly LayerRow[],
	problems: readonly Problem[],
): ReadonlyMap<string, RowProblems> {
	const nodeKeys = new Set(
		allRows(rows).flatMap((row) => (row.kind === "node" ? [row.key] : [])),
	);
	const own = new Map<string, Problem[]>();
	for (const problem of problems) {
		let path = problem.path;
		if (!path) continue;
		// A block inside an unknown type has no row, so its nearest one takes it.
		while (path.length > 2 && !nodeKeys.has(pathKey(path))) {
			path = path.slice(0, -2);
		}
		const key = pathKey(path);
		own.set(key, [...(own.get(key) ?? []), problem]);
	}

	const found = new Map<string, RowProblems>();
	const visit = (row: LayerRow): Problem[] => {
		const inside = row.children.flatMap(visit);
		const mine = own.get(row.key) ?? [];
		if (mine.length > 0 || inside.length > 0) {
			found.set(row.key, { own: mine, inside });
		}
		return [...mine, ...inside];
	};
	rows.forEach(visit);
	return found;
}

export type DropPosition = "before" | "after" | "on";

export interface Destination {
	parentPath: NodePath | null;
	slot: string;
	index: number;
	/** Aimed at a gap between rows, so the block has to land exactly there. */
	between: boolean;
}

/**
 * Where a drop on `row` puts a block: between rows inserts there, and on a
 * container or slot row appends to it. `null` when the drop means nothing.
 */
export function dropDestination(
	layout: Layout,
	row: LayerRow,
	position: DropPosition,
): Destination | null {
	let listPath: NodePath;
	let index: number;
	if (position === "on") {
		if (row.kind === "slot") {
			listPath = row.path;
		} else {
			const node = getNode(layout, row.path);
			const main = node && isKnown(node) ? slotsOf(node)[0] : undefined;
			if (!main) return null;
			listPath = [...row.path, main.key];
		}
		const list = getAt(layout, listPath);
		index = Array.isArray(list) ? list.length : 0;
	} else {
		if (row.kind === "slot") return null;
		listPath = row.path.slice(0, -1);
		index = (row.path.at(-1) as number) + (position === "after" ? 1 : 0);
	}
	return {
		parentPath: listPath.length > 1 ? listPath.slice(0, -1) : null,
		slot: listPath.at(-1) as string,
		index,
		between: position !== "on",
	};
}

export function allRows(rows: readonly LayerRow[]): LayerRow[] {
	return rows.flatMap((row) => [row, ...allRows(row.children)]);
}

/** `keys` without any that name no row; the same set when all of them do. */
export function pruneKeys(
	keys: ReadonlySet<string>,
	rows: readonly LayerRow[],
): ReadonlySet<string> {
	const valid = new Set(allRows(rows).map((row) => row.key));
	const kept = [...keys].filter((key) => valid.has(key));
	return kept.length === keys.size ? keys : new Set(kept);
}

/** Keeps position-based keys on the same blocks after a list's indexes change. */
export function shiftKeys(keys: ReadonlySet<string>, change: ListChange): Set<string> {
	if (change.type === "move") {
		const from = pathKey(change.path);
		const moved = [...keys].filter((key) => key === from || key.startsWith(`${from}.`));
		const rest = new Set([...keys].filter((key) => !moved.includes(key)));
		const next = shiftKeys(shiftKeys(rest, { type: "remove", path: change.path }), {
			type: "insert",
			path: change.to,
		});
		for (const key of moved) next.add(`${pathKey(change.to)}${key.slice(from.length)}`);
		return next;
	}
	const prefix = `${pathKey(change.path.slice(0, -1))}.`;
	const at = change.path[change.path.length - 1] as number;
	const shift = (index: number): number | null => {
		if (change.type === "insert") return index >= at ? index + 1 : index;
		if (index === at) return null;
		return index > at ? index - 1 : index;
	};
	const next = new Set<string>();
	for (const key of keys) {
		if (!key.startsWith(prefix)) {
			next.add(key);
			continue;
		}
		const [index, ...rest] = key.slice(prefix.length).split(".");
		const shifted = shift(Number(index));
		if (shifted !== null) next.add(`${prefix}${[shifted, ...rest].join(".")}`);
	}
	return next;
}

/** The change that puts the indexes back. */
export function invertChange(change: ListChange): ListChange {
	switch (change.type) {
		case "insert":
			return { type: "remove", path: change.path };
		case "remove":
			return { type: "insert", path: change.path };
		case "move":
			// `path` counts before the element leaves and `to` after, which is what
			// makes swapping them the reverse move, even across lists.
			return { type: "move", path: change.to, to: change.path };
	}
}

/** The keys of the row at `path` and of everything inside it. */
export function keysWithin(keys: ReadonlySet<string>, path: NodePath): string[] {
	const root = pathKey(path);
	return [...keys].filter((key) => key === root || key.startsWith(`${root}.`));
}

/** `keys` plus every row that has to be open for the node at `path` to show. */
export function withAncestors(keys: ReadonlySet<string>, path: NodePath): Set<string> {
	const next = new Set(keys);
	for (const ancestor of ancestorsOf(path)) {
		next.add(pathKey(ancestor));
		next.add(pathKey(path.slice(0, ancestor.length + 1)));
	}
	return next;
}
