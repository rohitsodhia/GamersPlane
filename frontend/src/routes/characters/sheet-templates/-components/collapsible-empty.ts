// Whether a `collapsible` holds only fields nobody filled in, so that a sheet
// being read can leave it and its toggles out.

import { CONTROL_TYPES } from "./control-types";
import { isRepeaterRowAction } from "./repeater-context";
import {
	gridRowNodes,
	isNode,
	nodeList,
	sameScopeChildren,
	scopeKeysFor,
	storeKey,
} from "./scope-keys";
import type { Path, Scope } from "./sheet-values";
import { isBlankRichText, plainTextValue, richTextValue } from "./textarea-value";
import type { SelectOption, SheetElement } from "./types";

const isBlankText = (value: unknown) => String(value ?? "").trim() === "";

function isEmptyValue(node: SheetElement, value: unknown): boolean {
	switch (node.type) {
		case "checkbox":
			return value !== true;
		case "textarea":
			return node.richtext
				? isBlankRichText(richTextValue(value))
				: isBlankText(plainTextValue(value));
		case "select": {
			const shown = nodeList<SelectOption>(node.values).find(
				(o) => (typeof o === "string" ? o : o?.value) === value,
			);
			return isBlankText(typeof shown === "object" ? shown.label : shown);
		}
		default:
			return isBlankText(value);
	}
}

function toggleTargets(nodes: readonly SheetElement[], name: string): boolean {
	return nodes.some(
		(node) =>
			isNode(node) &&
			((node.type === "collapsible" && node.name === name) ||
				sameScopeChildren(node).some((list) => toggleTargets(list, name))),
	);
}

/**
 * True when `nodes` (a collapsible's content) hold at least one field, every
 * field is empty, and nothing else in them is worth showing.
 */
export function holdsNothing(
	nodes: readonly SheetElement[],
	scope: Scope,
	get: (path: Path) => unknown,
): boolean {
	let fields = 0;

	// A null `at` is the template of a repeater with no rows: nothing in it is on
	// the page, but its fields still count and a `live` one still keeps it.
	// `disclosure` is what a toggle can reach from here: this content, or one row's
	// template.
	function every(
		list: readonly SheetElement[],
		at: Scope | null,
		inTable: boolean,
		disclosure: readonly SheetElement[],
	): boolean {
		return list.every((node) => visit(node, at, inTable, disclosure));
	}

	function row(template: readonly SheetElement[], path: Path | null) {
		const at = path && { path, keys: scopeKeysFor(template), root: scope.root };
		return every(template, at, true, template);
	}

	function visit(
		node: SheetElement,
		at: Scope | null,
		inTable: boolean,
		disclosure: readonly SheetElement[],
	): boolean {
		if (!isNode(node)) return true;
		if ((node as { live?: unknown }).live === true) return false;
		if (at != null && (node as { roll?: unknown }).roll != null) return false;

		if (CONTROL_TYPES.has(node.type)) {
			fields++;
			if (at == null) return true;
			const { name } = node as { name: string };
			return isEmptyValue(node, get([...at.path, storeKey(at.keys, name)]));
		}

		switch (node.type) {
			case "repeater": {
				const template = nodeList(node.content);
				const path = at && [...at.path, storeKey(at.keys, node.name)];
				const rows = path && get(path);
				if (!every(nodeList(node.header), at, true, disclosure)) return false;
				if (!path || !Array.isArray(rows) || rows.length === 0) {
					return row(template, null);
				}
				return rows.every((_, i) => row(template, [...path, i]));
			}
			case "grid":
			case "template_grid": {
				const headers = sameScopeChildren(node);
				if (!headers.every((list) => every(list, at, true, disclosure))) {
					return false;
				}
				if (at != null && node.type === "template_grid" && node.label_roll) {
					return false;
				}
				const path = at && [...at.path, storeKey(at.keys, node.name)];
				return gridRowNodes(node).every(({ nodes: cells, id }) =>
					row(cells, path && [...path, id]),
				);
			}
			case "label":
				return true;
			case "text":
				if (at == null) return true;
				return node.formula == null && (inTable || isBlankText(node.text));
			case "button":
				return at == null || isRepeaterRowAction(node.on_click);
			case "collapsible-toggle":
				return at == null || toggleTargets(disclosure, node.target);
			case "header":
			case "loop":
				return at == null;
			default:
				return sameScopeChildren(node).every((list) =>
					every(list, at, inTable, disclosure),
				);
		}
	}

	const content = nodeList(nodes);
	return every(content, scope, false, content) && fields > 0;
}
