import { boundControlIndex } from "./group-field";
import { getNode, type Layout, type NodePath, ROOT_SLOT } from "./paths";

// Mirrors REQUIRED_FIELDS, _ROOT_SCOPE_CONTAINERS, and _collect_root_fields in
// api/src/app/character_sheets/layout_validation.py; keep them in step.
export const REQUIRED_FIELDS = { name: "input", notes: "textarea" } as const;
export type RequiredName = keyof typeof REQUIRED_FIELDS;
export const REQUIRED_NAMES = Object.keys(REQUIRED_FIELDS) as RequiredName[];

const ROOT_SCOPE_CONTAINERS = new Set(["section", "group", "list", "collapsible"]);

export const REQUIRED_EXPLANATION = "Every sheet needs this field to be published.";

export interface RequiredEntry {
	/** Elements of the right type holding the name. */
	matches: NodePath[];
	/** Elements of another type holding the name; the API rejects the sheet for these. */
	conflicts: NodePath[];
}

const isRequiredName = (name: unknown): name is RequiredName =>
	typeof name === "string" && Object.hasOwn(REQUIRED_FIELDS, name);

export function collectRequired(layout: Layout): Record<RequiredName, RequiredEntry> {
	const found: Record<RequiredName, RequiredEntry> = {
		name: { matches: [], conflicts: [] },
		notes: { matches: [], conflicts: [] },
	};
	const walk = (nodes: unknown, base: NodePath) => {
		if (!Array.isArray(nodes)) return;
		nodes.forEach((raw, index) => {
			if (raw === null || typeof raw !== "object") return;
			const node = raw as { type?: unknown; name?: unknown; content?: unknown };
			const path = [...base, index];
			if (isRequiredName(node.name)) {
				const entry = found[node.name];
				(node.type === REQUIRED_FIELDS[node.name]
					? entry.matches
					: entry.conflicts
				).push(path);
			}
			if (typeof node.type === "string" && ROOT_SCOPE_CONTAINERS.has(node.type)) {
				walk(node.content, [...path, "content"]);
			}
		});
	};
	walk(layout[ROOT_SLOT], [ROOT_SLOT]);
	return found;
}

export function requiredCounts(layout: Layout): Record<RequiredName, number> {
	const found = collectRequired(layout);
	return { name: found.name.matches.length, notes: found.notes.matches.length };
}

export const requiredLabel = (name: RequiredName) =>
	name === "name" ? "Name" : "Notes";

/** Which required field the element at `path` is, or `null`. */
export function requiredNameAt(layout: Layout, path: NodePath): RequiredName | null {
	const key = path.join(".");
	const found = collectRequired(layout);
	return (
		REQUIRED_NAMES.find((name) =>
			found[name].matches.some((match) => match.join(".") === key),
		) ?? null
	);
}

export const isRequiredField = (layout: Layout, path: NodePath) =>
	requiredNameAt(layout, path) !== null;

/**
 * The required field the selection stands for: the element itself, or a group's
 * bound control.
 */
export function requiredFieldFor(
	layout: Layout,
	selection: NodePath,
): RequiredName | null {
	const node = getNode(layout, selection);
	if (node?.type === "group") {
		const index = boundControlIndex(node);
		return index < 0 ? null : requiredNameAt(layout, [...selection, "content", index]);
	}
	return requiredNameAt(layout, selection);
}

/** The error to show when `after` has lost every match of a field `before` had. */
export function requiredLoss(before: Layout, after: Layout): string | null {
	const was = requiredCounts(before);
	const now = requiredCounts(after);
	const lost = REQUIRED_NAMES.find((name) => was[name] > 0 && now[name] === 0);
	return lost ? `Every sheet needs a ${requiredLabel(lost)} field.` : null;
}
