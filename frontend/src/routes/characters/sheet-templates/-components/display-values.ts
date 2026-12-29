// Display mode never writes defaults or computed results into the store (only
// edit mode does), yet formulas, `style_when`, and the like read the store. This
// fills the gap once up front so a character that was never opened in edit mode
// reads the same values its controls show.

import { dependsOnItself, formulaReads, registerComputed } from "./computed-cycles";
import type { Expr } from "./formula";
import { evaluate } from "./formula";
import { createRefResolver } from "./loop-context";
import {
	gridRowNodes,
	isNode,
	nodeList,
	sameScopeChildren,
	scopeKeysFor,
	storeKey,
} from "./scope-keys";
import {
	createSheetStore,
	type Path,
	type Scope,
	type ScopeValues,
	type SheetStore,
} from "./sheet-values";
import type { SheetElement } from "./types";
import { inputDefault } from "./whole-number";

const MAX_PASSES = 8;

interface ComputedField {
	scope: Scope;
	path: Path;
	formula: Expr;
}

/**
 * `values` plus, for every value field with nothing stored, its `default`, and
 * for every computed `text` with nothing stored, its result. A stored value
 * (including `null` and `""`) always wins. Computed fields inside a `loop` are
 * skipped: they need `$index` / `$item`, which aren't known here.
 */
export function completeDisplayValues(
	elements: readonly SheetElement[],
	values: ScopeValues,
): ScopeValues {
	const store = createSheetStore(values);
	const rootKeys = scopeKeysFor(elements);
	const computed: ComputedField[] = [];

	function fillDefault(path: Path, value: unknown) {
		if (value !== undefined && store.get(path) === undefined) store.set(path, value);
	}

	function walkScope(nodes: readonly SheetElement[], path: Path) {
		const scope: Scope = { path, keys: scopeKeysFor(nodes), root: rootKeys };
		for (const node of nodeList(nodes)) visit(node, scope, false);
	}

	function visit(node: SheetElement, scope: Scope, inLoop: boolean) {
		if (!isNode(node)) return;
		const name = (node as { name?: unknown }).name;
		if (typeof name === "string") {
			const path = [...scope.path, storeKey(scope.keys, name)];
			switch (node.type) {
				case "input":
					fillDefault(path, inputDefault(node.default, node.value_type));
					break;
				case "textarea":
					if (!node.richtext) fillDefault(path, node.default);
					break;
				case "select":
				case "checkbox":
					fillDefault(path, node.default);
					break;
				case "text":
					if (node.formula != null && !inLoop && store.get(path) === undefined) {
						computed.push({ scope, path, formula: node.formula });
					}
					break;
				case "repeater": {
					const rows = store.get(path);
					if (Array.isArray(rows)) {
						rows.forEach((_, i) => {
							walkScope(node.content, [...path, i]);
						});
					}
					break;
				}
				case "grid":
				case "template_grid":
					for (const row of gridRowNodes(node)) {
						walkScope(row.nodes, [...path, row.id]);
					}
					break;
			}
		}
		for (const children of sameScopeChildren(node)) {
			for (const child of children) visit(child, scope, inLoop || node.type === "loop");
		}
	}

	walkScope(nodeList(elements), []);
	fillComputed(store, computed);
	return store.snapshot();
}

function fillComputed(store: SheetStore, fields: readonly ComputedField[]) {
	const mine = fields.filter((f) => store.get(f.path) === undefined);
	for (const f of mine) {
		registerComputed(store, f.path, formulaReads(store, f.formula, f.scope, null));
	}
	for (let pass = 0; pass < MAX_PASSES; pass++) {
		let changed = false;
		for (const f of mine) {
			// Left unstored, as edit mode leaves it.
			if (dependsOnItself(store, f.path)) continue;
			const resolve = createRefResolver((p) => store.get(p), f.scope, null);
			let result: unknown;
			try {
				result = evaluate(f.formula, resolve);
			} catch {
				continue;
			}
			if (!Object.is(store.get(f.path), result)) {
				store.set(f.path, result);
				changed = true;
			}
		}
		if (!changed) break;
	}
}
