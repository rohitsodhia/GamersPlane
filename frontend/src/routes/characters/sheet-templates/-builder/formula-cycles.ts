// Whether a calculated field would read its own result, checked on the template.
// The renderer's `computed-cycles.ts` guards the same thing on live values; this
// one counts every ref in a formula, taken branch or not.

import { type NodePath, ROOT_SLOT } from "../-components/node-path";
import type { SheetElement } from "../-components/types";
import { refContext, refTargets } from "./field-refs";
import { isComputed } from "./group-field";
import { CHILD_KEYS, getNode, type Layout } from "./paths";

/** Every ref in a formula tree, which may be malformed. */
export function formulaRefs(expr: unknown): string[] {
	if (typeof expr !== "object" || expr === null) return [];
	const { ref, args } = expr as { ref?: unknown; args?: unknown };
	if (typeof ref === "string") return [ref];
	return Array.isArray(args) ? args.flatMap(formulaRefs) : [];
}

function computedPaths(layout: Layout): Map<SheetElement, NodePath> {
	const paths = new Map<SheetElement, NodePath>();
	const visit = (list: unknown, listPath: NodePath) => {
		if (!Array.isArray(list)) return;
		list.forEach((node, index) => {
			if (typeof node !== "object" || node === null) return;
			const path = [...listPath, index];
			if (isComputed(node as SheetElement)) paths.set(node as SheetElement, path);
			for (const key of CHILD_KEYS) {
				visit((node as Record<string, unknown>)[key], [...path, key]);
			}
		});
	};
	visit(layout[ROOT_SLOT], [ROOT_SLOT]);
	return paths;
}

/** A field's name, prefixed with its row key in a table with its own rows. */
function fieldTitle(layout: Layout, path: NodePath): string {
	const name = (getNode(layout, path) as { name?: string }).name ?? "";
	const parent = getNode(layout, path.slice(0, -2));
	return parent?.type === "grid_row" ? `${parent.key}.${name}` : name;
}

/**
 * The shortest chain of fields by which `formula`, on the node at `path`, would
 * read that node's own result (`total`, `bonus`, `total`), or `null`.
 */
export function formulaCycle(
	layout: Layout,
	path: NodePath,
	formula: unknown,
): string[] | null {
	const self = getNode(layout, path);
	if (!self) return null;
	const paths = computedPaths(layout);
	const seen = new Set<SheetElement>();
	const pending = [{ path, formula, chain: [fieldTitle(layout, path)] }];
	// Grows while it is walked, so shorter chains are tried first.
	for (const current of pending) {
		const context = refContext(layout, current.path, "formula");
		for (const ref of formulaRefs(current.formula)) {
			for (const target of refTargets(ref, context)) {
				if (target === self) return [...current.chain, pending[0].chain[0]];
				const targetPath = paths.get(target);
				if (!targetPath || seen.has(target)) continue;
				seen.add(target);
				pending.push({
					path: targetPath,
					formula: (target as { formula?: unknown }).formula,
					chain: [...current.chain, fieldTitle(layout, targetPath)],
				});
			}
		}
	}
	return null;
}
