import type { SheetElement } from "../-components/types";
import { DESCRIPTORS, slotsOf, typeLabel } from "./descriptors";
import { boundControlIndex } from "./group-field";
import { ancestorsOf, type Layout, type NodePath, pathKey, ROOT_SLOT } from "./paths";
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

/** A change to one list's indexes. */
export type ListChange =
	| { type: "insert" | "remove"; path: NodePath }
	/** A swap of the element at `path` with its sibling at `to`. */
	| { type: "move"; path: NodePath; to: number };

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
	const prefix = `${pathKey(change.path.slice(0, -1))}.`;
	const at = change.path[change.path.length - 1] as number;
	const shift = (index: number): number | null => {
		if (change.type === "insert") return index >= at ? index + 1 : index;
		if (change.type === "move") {
			if (index === at) return change.to;
			return index === change.to ? at : index;
		}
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

/** `keys` plus every row that has to be open for the node at `path` to show. */
export function withAncestors(keys: ReadonlySet<string>, path: NodePath): Set<string> {
	const next = new Set(keys);
	for (const ancestor of ancestorsOf(path)) {
		next.add(pathKey(ancestor));
		next.add(pathKey(path.slice(0, ancestor.length + 1)));
	}
	return next;
}

export const LAYERS_STORAGE_KEY = "sheet-template-builder:layers";

export function loadLayersOpen(): boolean {
	try {
		return localStorage.getItem(LAYERS_STORAGE_KEY) === "true";
	} catch {
		return false;
	}
}

export function saveLayersOpen(open: boolean) {
	try {
		localStorage.setItem(LAYERS_STORAGE_KEY, String(open));
	} catch {
		// Storage unavailable: the choice just isn't remembered.
	}
}
