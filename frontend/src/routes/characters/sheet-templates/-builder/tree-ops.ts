import { hasLabel } from "../-components/group-layout";
import { type NodePath, pathKey, ROOT_SLOT } from "../-components/node-path";
import { scopeKeysFor } from "../-components/scope-keys";
import type { SheetElement, SheetSchema } from "../-components/types";
import { parseWholeNumber } from "../-components/whole-number";
import {
	controlIndexes,
	firstLabelIndex,
	isControl,
	isLabelTarget,
	namedFieldIndex,
	PLACEHOLDER_NAME,
	slugName,
	withClassToken,
} from "./group-field";
import {
	namesInScope,
	nextFreeName,
	type Rename,
	renameCollisions,
	rowKeys,
	type ScopeOwner,
	scopeOf,
} from "./names";
import {
	CHILD_KEYS,
	flowAt,
	getAt,
	getNode,
	isValidPath,
	type Layout,
	parentOf,
	setIn,
} from "./paths";
import {
	canInsert,
	canOffer,
	rowRemoveButtonPaths,
	strandsRowButton,
} from "./placement";
import { followRename, type RenameSummary } from "./rename-refs";
import { isRequiredField, requiredLoss } from "./required";

export interface OpResult {
	schema: SheetSchema;
	/** Where the selection should land; `null` when nothing is left to select. */
	selection: NodePath | null;
	/** Set when a rename had references to follow. */
	refs?: RenameSummary;
}

export class TreeOpError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "TreeOpError";
	}
}

function withBase(layout: Layout): SheetSchema {
	const base: Record<string, unknown> =
		layout.schema_version === undefined
			? { schema_version: 1, ...layout }
			: { ...layout };
	if (!Array.isArray(base[ROOT_SLOT])) base[ROOT_SLOT] = [];
	return base as unknown as SheetSchema;
}

function requireNode(layout: Layout, path: NodePath): SheetElement {
	const node = isValidPath(layout, path) ? getNode(layout, path) : undefined;
	if (!node) throw new TreeOpError(`No element at ${JSON.stringify(path)}`);
	return node;
}

function siblingsOf(layout: Layout, path: NodePath) {
	requireNode(layout, path);
	const ref = parentOf(path);
	if (!ref) throw new TreeOpError(`Not an element path: ${JSON.stringify(path)}`);
	const listPath = path.slice(0, -1);
	return { ref, listPath, list: getAt(layout, listPath) as SheetElement[] };
}

function placeAt(
	layout: Layout,
	listPath: NodePath,
	list: readonly SheetElement[],
	index: number,
	node: SheetElement,
): OpResult {
	if (!Number.isInteger(index) || index < 0 || index > list.length) {
		throw new TreeOpError(
			`Index ${index} is out of range for ${JSON.stringify(listPath)}`,
		);
	}
	const next = [...list.slice(0, index), node, ...list.slice(index)];
	return {
		schema: setIn(layout, listPath, next) as SheetSchema,
		selection: [...listPath, index],
	};
}

/**
 * Keeps a group's label on the field it already had. With none flagged, the flag
 * goes to the group's earlier field, even if `added` now sits ahead of it.
 */
function claimLabel(
	layout: SheetSchema,
	groupPath: NodePath,
	added?: number,
): SheetSchema {
	const group = getNode(layout, groupPath);
	if (group?.type !== "group") return layout;
	const controls = controlIndexes(group);
	const taken = controls.some((i) => i !== added && isLabelTarget(group, i));
	const target = taken ? undefined : (controls.find((i) => i !== added) ?? added);
	const flag = (schema: SheetSchema, index: number, value: true | undefined) =>
		setKey(schema, [...groupPath, "content", index], "attach_label", value).schema;

	let next = layout;
	if (added !== undefined && added !== target) next = flag(next, added, undefined);
	if (target !== undefined) next = flag(next, target, true);
	return next;
}

/** Applies `claimLabel` when the block now at `path` is a field in a group. */
function claimLabelFor(schema: SheetSchema, path: NodePath): SheetSchema {
	const ref = parentOf(path);
	const node = getNode(schema, path);
	return ref?.parentPath && node && isControl(node)
		? claimLabel(schema, ref.parentPath, ref.index)
		: schema;
}

export function insert(
	layout: Layout,
	parentPath: NodePath | null,
	slot: string,
	index: number,
	node: SheetElement,
): OpResult {
	const base = withBase(layout);
	if (parentPath && !isValidPath(base, parentPath)) {
		throw new TreeOpError(`No element at ${JSON.stringify(parentPath)}`);
	}
	if (!canInsert(base, parentPath, slot, node)) {
		throw new TreeOpError(`A "${node.type}" can't go in "${slot}" here`);
	}
	const listPath = [...(parentPath ?? []), slot];
	const existing = getAt(base, listPath);
	if (existing !== undefined && !Array.isArray(existing)) {
		throw new TreeOpError(`"${slot}" is not a list`);
	}
	const list = (existing as SheetElement[] | undefined) ?? [];
	const placed = placeAt(base, listPath, list, gridRowIndex(list, node, index), node);
	const at = placed.selection as NodePath;
	return {
		...placed,
		schema:
			node.type === "group"
				? claimLabel(placed.schema, at)
				: claimLabelFor(placed.schema, at),
	};
}

// The renderer reads a grid's first header, so a header goes first and a row never ahead of it.
function gridRowIndex(
	list: readonly SheetElement[],
	node: SheetElement,
	index: number,
): number {
	if (node.type === "grid_header") return 0;
	if (node.type === "grid_row" && list[0]?.type === "grid_header") {
		return Math.max(index, 1);
	}
	return index;
}

/** Whether a block inserted ahead of the one at `path` would stay ahead of it. */
export function canInsertBefore(layout: Layout, path: NodePath): boolean {
	const { ref, list } = siblingsOf(layout, path);
	const row = { type: "grid_row" } as SheetElement;
	return gridRowIndex(list, row, ref.index) === ref.index;
}

export const canDuplicate = (node: SheetElement) => node.type !== "grid_header";

export function remove(layout: Layout, path: NodePath): OpResult {
	const { ref, listPath, list } = siblingsOf(layout, path);
	const next = list.filter((_, i) => i !== ref.index);
	let selection: NodePath | null;
	if (ref.index < next.length) selection = [...listPath, ref.index];
	else if (ref.index > 0) selection = [...listPath, ref.index - 1];
	else selection = ref.parentPath;
	return { schema: setIn(layout, listPath, next) as SheetSchema, selection };
}

/** Moves one step within the same slot. At either end it returns `layout` itself. */
export function move(layout: Layout, path: NodePath, delta: -1 | 1): OpResult {
	const { ref, listPath, list } = siblingsOf(layout, path);
	const target = ref.index + delta;
	if (target < 0 || target >= list.length) {
		return { schema: layout as SheetSchema, selection: path };
	}
	const node = list[ref.index];
	const others = list.filter((_, i) => i !== ref.index);
	if (gridRowIndex(others, node, target) !== target) {
		return { schema: layout as SheetSchema, selection: path };
	}
	const next = list.slice();
	[next[ref.index], next[target]] = [next[target], next[ref.index]];
	return {
		schema: setIn(layout, listPath, next) as SheetSchema,
		selection: [...listPath, target],
	};
}

export interface MoveResult extends OpResult {
	selection: NodePath;
	renamed: Rename[];
	/** Set when values characters have already saved won't follow the block. */
	valuesLeft: { from: ScopeOwner | null; to: ScopeOwner | null } | null;
}

/** Where a move lands, before any renaming the destination calls for. */
function planMove(
	layout: Layout,
	from: NodePath,
	parentPath: NodePath | null,
	slot: string,
	index: number,
) {
	const { ref, listPath, list } = siblingsOf(layout, from);
	const node = list[ref.index];
	if (parentPath && pathKey([...parentPath, ""]).startsWith(pathKey([...from, ""]))) {
		throw new TreeOpError("A block can't be moved into itself");
	}
	if (parentPath) requireNode(layout, parentPath);
	const destList = [...(parentPath ?? []), slot];
	const existing = getAt(layout, destList);
	if (existing !== undefined && !Array.isArray(existing)) {
		throw new TreeOpError(`"${slot}" is not a list`);
	}
	const length = (existing as SheetElement[] | undefined)?.length ?? 0;
	if (!Number.isInteger(index) || index < 0 || index > length) {
		throw new TreeOpError(
			`Index ${index} is out of range for ${JSON.stringify(destList)}`,
		);
	}
	const others = list.filter((_, i) => i !== ref.index);

	if (pathKey(destList) === pathKey(listPath)) {
		const at = gridRowIndex(others, node, index > ref.index ? index - 1 : index);
		const placed = [...others.slice(0, at), node, ...others.slice(at)];
		return {
			schema:
				at === ref.index
					? (layout as SheetSchema)
					: (setIn(layout, listPath, placed) as SheetSchema),
			selection: [...listPath, at],
			node,
			sameList: true,
			sourceList: listPath,
			destList,
		};
	}

	const removed = setIn(layout, listPath, others) as SheetSchema;
	// Taking the block out shifts every later sibling, and whatever is inside them.
	const depth = listPath.length;
	const shifted = [...destList];
	if (
		destList.length > depth &&
		pathKey(destList.slice(0, depth)) === pathKey(listPath) &&
		(destList[depth] as number) > ref.index
	) {
		shifted[depth] = (destList[depth] as number) - 1;
	}
	const newParent = parentPath ? shifted.slice(0, -1) : null;
	if (
		!canOffer(removed, newParent, slot, node) ||
		strandsRowButton(removed, shifted, node)
	) {
		throw new TreeOpError(`A "${node.type}" can't go in "${slot}" here`);
	}
	const target = (getAt(removed, shifted) as SheetElement[] | undefined) ?? [];
	const at = gridRowIndex(target, node, index);
	const placed = [...target.slice(0, at), node, ...target.slice(at)];
	return {
		schema: setIn(removed, shifted, placed) as SheetSchema,
		selection: [...shifted, at],
		node,
		sameList: false,
		sourceList: listPath,
		destList,
	};
}

/**
 * Moves the element at `from` to `index` of a slot, counting that slot as it is
 * before the move. Ids are kept, so moving a field back reconnects its values.
 * Where the move changes the value scope, colliding names are renamed.
 */
export function moveTo(
	layout: Layout,
	from: NodePath,
	parentPath: NodePath | null,
	slot: string,
	index: number,
): MoveResult {
	const plan = planMove(layout, from, parentPath, slot, index);
	const { selection, sameList } = plan;
	if (sameList) {
		return { schema: plan.schema, selection, renamed: [], valuesLeft: null };
	}

	const before = scopeOf(layout, plan.sourceList);
	const after = scopeOf(layout, plan.destList);
	const scopeChanged = pathKey(before.list) !== pathKey(after.list);
	// A table row's values are stored under its table, whichever scope that is in.
	const changesTable = plan.node.type === "grid_row";
	const node = structuredClone(plan.node);
	let renamed: Rename[] = [];
	if (node.type === "grid_row") {
		const taken = rowKeys((getAt(layout, plan.destList) ?? []) as SheetElement[]);
		const key = nextFreeName(node.key, taken);
		if (key !== node.key) renamed = [{ from: node.key, to: key }];
		node.key = key;
	} else if (scopeChanged) {
		const taken = namesInScope(
			remove(plan.schema, selection).schema,
			parentOf(selection)?.parentPath ?? null,
			slot,
		);
		renamed = renameCollisions([node], taken);
	}

	const leaves =
		(scopeChanged || changesTable) &&
		scopeKeysFor([plan.node], { quiet: true }).size > 0;
	return {
		schema: claimLabelFor(
			setIn(plan.schema, selection, node) as SheetSchema,
			selection,
		),
		selection,
		renamed,
		valuesLeft: leaves ? { from: before.owner, to: after.owner } : null,
	};
}

/**
 * Whether `moveTo` would succeed and leave the required fields in place. With
 * `exact`, the block also has to land at `index`, not be pushed elsewhere to
 * keep a table's header first.
 */
export function canMoveTo(
	layout: Layout,
	from: NodePath,
	parentPath: NodePath | null,
	slot: string,
	index: number,
	exact: boolean,
): boolean {
	try {
		const plan = planMove(layout, from, parentPath, slot, index);
		if (requiredLoss(layout, plan.schema)) return false;
		const fromIndex = from.at(-1) as number;
		const asked = plan.sameList && index > fromIndex ? index - 1 : index;
		return !exact || plan.selection.at(-1) === asked;
	} catch (err) {
		if (!(err instanceof TreeOpError)) throw err;
		return false;
	}
}

export function stripIds(node: SheetElement): void {
	delete node.id;
	if (node.type === "template_grid") {
		for (const item of node.items ?? []) delete item.id;
	}
	for (const key of CHILD_KEYS) {
		const children = (node as unknown as Record<string, unknown>)[key];
		if (Array.isArray(children)) {
			for (const child of children as SheetElement[]) stripIds(child);
		}
	}
}

/**
 * Inserts a copy right after the original. Copied `id`s are dropped so the
 * server mints new ones, and any `name` that would collide in the original's
 * scope is renamed (`str` becomes `str_2`). Refs inside the copy still point at
 * the original fields.
 */
export function duplicate(layout: Layout, path: NodePath): OpResult {
	const { ref, listPath, list } = siblingsOf(layout, path);
	if (!canDuplicate(list[ref.index])) {
		throw new TreeOpError("A table has only one header");
	}
	const copy = structuredClone(list[ref.index]);
	stripIds(copy);
	// A table row's fields are a scope of their own; only its key can collide.
	if (copy.type === "grid_row") {
		copy.key = nextFreeName(copy.key, rowKeys(list));
	} else {
		renameCollisions([copy], namesInScope(layout, ref.parentPath, ref.slot));
	}
	const placed = placeAt(layout, listPath, list, ref.index + 1, copy);
	return {
		...placed,
		schema: claimLabelFor(placed.schema, placed.selection as NodePath),
	};
}

/** Ticking a field in a group unticks its other fields, in the same result. */
export function setAttachLabel(layout: Layout, path: NodePath, on: boolean): OpResult {
	let { schema } = setKey(layout, path, "attach_label", on ? true : undefined);
	const ref = parentOf(path);
	const parent = ref?.parentPath ? getNode(layout, ref.parentPath) : undefined;
	if (on && ref?.parentPath && parent?.type === "group") {
		for (const index of controlIndexes(parent)) {
			if (index === ref.index) continue;
			const sibling = [...ref.parentPath, "content", index];
			schema = setKey(schema, sibling, "attach_label", undefined).schema;
		}
	}
	return { schema, selection: path };
}

const isNegative = (value: unknown) => (parseWholeNumber(value) ?? 0) < 0;

/**
 * Switches an `input` between text and whole number, converting its `default`
 * to match in the same result. A default the new type can't hold is removed:
 * unparseable text, or a negative number where negatives aren't allowed. A
 * whole number also loses `autocomplete`, which only text takes.
 */
export function setValueType(
	layout: Layout,
	path: NodePath,
	wholeNumber: boolean,
): OpResult {
	const { default: current, allow_negative } = requireNode(layout, path) as {
		default?: unknown;
		allow_negative?: unknown;
	};
	let { schema } = setKey(layout, path, "value_type", wholeNumber ? "int" : undefined);
	if (!wholeNumber) {
		schema = setKey(schema, path, "allow_negative", undefined).schema;
		schema = setKey(schema, path, "format", undefined).schema;
		if (typeof current === "number") {
			schema = setKey(schema, path, "default", String(current)).schema;
		}
	} else {
		const next = typeof current === "string" ? parseWholeNumber(current) : current;
		const kept = allow_negative !== true && isNegative(next) ? undefined : next;
		schema = setKey(schema, path, "default", kept).schema;
		schema = setKey(schema, path, "autocomplete", undefined).schema;
	}
	return { schema, selection: path };
}

/** Disallowing negatives drops a negative `default` in the same result. */
export function setAllowNegative(
	layout: Layout,
	path: NodePath,
	on: boolean,
): OpResult {
	const { default: current } = requireNode(layout, path) as { default?: unknown };
	let { schema } = setKey(layout, path, "allow_negative", on ? true : undefined);
	if (!on && isNegative(current)) {
		schema = setKey(schema, path, "default", undefined).schema;
	}
	return { schema, selection: path };
}

/** The API rejects a rich text box that is `live`, so turning rich text on drops it. */
export function setRichText(layout: Layout, path: NodePath, on: boolean): OpResult {
	let { schema } = setKey(layout, path, "richtext", on ? true : undefined);
	if (on) schema = setKey(schema, path, "live", undefined).schema;
	return { schema, selection: path };
}

/**
 * Sets `key` on the element at `path`, or removes it when `value` is `undefined`.
 * Changing a `name` or a row key takes its references along.
 */
export function setKey(
	layout: Layout,
	path: NodePath,
	key: string,
	value: unknown,
): OpResult {
	const node = requireNode(layout, path);
	if (key === "type") throw new TreeOpError("An element's type can't be changed");
	const record = node as unknown as Record<string, unknown>;
	const unchanged =
		(value === undefined && !(key in record)) || Object.is(record[key], value);
	if (unchanged) return { schema: layout as SheetSchema, selection: path };
	const next =
		value === undefined
			? Object.fromEntries(Object.entries(record).filter(([k]) => k !== key))
			: { ...record, [key]: value };
	const changed = setIn(layout, path, next) as SheetSchema;
	const { schema, refs } = followRename(layout, changed, path, key);
	return { schema, selection: path, ...(refs && { refs }) };
}

function requireGroup(layout: Layout, path: NodePath): SheetElement {
	const node = requireNode(layout, path);
	if (node.type !== "group") throw new TreeOpError("Only a group has a label");
	return node;
}

/**
 * Sets the group's first label and lets the bound control's `name` follow it,
 * in one result so a single undo reverts both. The name follows only while it is
 * still the generated one: a placeholder from the Fields presets (`field_2`), or
 * what `nextFreeName(slugName(oldLabel))` would give. A name the author typed
 * matches neither, so it is left alone; there is no stored "auto" flag, which
 * keeps hand-written JSON working. An unusable slug (empty, or starting with a
 * digit) also leaves the name alone, as does a required field (`name`, `notes`).
 */
export function renameField(
	layout: Layout,
	groupPath: NodePath,
	label: string,
): OpResult {
	const group = requireGroup(layout, groupPath);
	const content = (group as { content: SheetElement[] }).content;
	const labelIndex = firstLabelIndex(group);
	if (labelIndex < 0) throw new TreeOpError("This group has no label");
	const { text } = content[labelIndex] as { text?: unknown };
	const oldLabel = typeof text === "string" ? text : "";
	if (oldLabel === label)
		return { schema: layout as SheetSchema, selection: groupPath };

	let schema = setKey(
		layout,
		[...groupPath, "content", labelIndex],
		"text",
		label,
	).schema;
	const controlIndex = namedFieldIndex(group);
	const ref = parentOf(groupPath);
	const slug = slugName(label);
	const oldName = (content[controlIndex] as { name?: unknown } | undefined)?.name;
	let refs: RenameSummary | undefined;
	if (
		controlIndex >= 0 &&
		ref &&
		slug &&
		typeof oldName === "string" &&
		!isRequiredField(layout, [...groupPath, "content", controlIndex])
	) {
		const taken = new Set(namesInScope(layout, ref.parentPath, ref.slot));
		taken.delete(oldName);
		const oldSlug = slugName(oldLabel);
		const generated =
			PLACEHOLDER_NAME.test(oldName) ||
			(oldSlug !== "" && oldName === nextFreeName(oldSlug, taken));
		if (generated) {
			({ schema, refs } = setKey(
				schema,
				[...groupPath, "content", controlIndex],
				"name",
				nextFreeName(slug, taken),
			));
		}
	}
	return { schema, selection: groupPath, ...(refs && { refs }) };
}

/** Edits a `label`'s text; the first label of a group goes through `renameField`. */
export function setLabelText(
	layout: Layout,
	labelPath: NodePath,
	text: string,
): OpResult {
	const ref = parentOf(labelPath);
	const parent = ref?.parentPath ? getNode(layout, ref.parentPath) : undefined;
	if (
		ref?.parentPath &&
		parent?.type === "group" &&
		firstLabelIndex(parent) === ref.index
	) {
		return { ...renameField(layout, ref.parentPath, text), selection: labelPath };
	}
	return setKey(layout, labelPath, "text", text);
}

export function setGroupControlName(
	layout: Layout,
	groupPath: NodePath,
	name: string | undefined,
): OpResult {
	const group = requireGroup(layout, groupPath);
	const index = namedFieldIndex(group);
	if (index < 0) throw new TreeOpError("This group has no single field to name");
	const result = setKey(layout, [...groupPath, "content", index], "name", name);
	return { ...result, selection: groupPath };
}

/**
 * Puts a group's label above or beside its control, writing `stacked` or
 * `inline` only where the group's place doesn't already do that.
 */
export function setLabelPosition(
	layout: Layout,
	groupPath: NodePath,
	position: "above" | "beside" | undefined,
): OpResult {
	const group = requireGroup(layout, groupPath);
	const aboveByDefault = flowAt(layout, groupPath) === "row" && hasLabel(group);
	const stacked = position === "above" && !aboveByDefault;
	const inline = position === "beside" && aboveByDefault;
	const cls = (group as { class?: string }).class;
	return setKey(
		layout,
		groupPath,
		"class",
		withClassToken(withClassToken(cls, "stacked", stacked), "inline", inline),
	);
}

/** Adds a remove button to a repeater's row template, or removes every one it has. */
export function setRowRemoveButton(
	layout: Layout,
	repeaterPath: NodePath,
	on: boolean,
): OpResult {
	const repeater = requireNode(layout, repeaterPath);
	if (repeater.type !== "repeater")
		throw new TreeOpError("Only repeating rows have one");
	const existing = rowRemoveButtonPaths(repeater);
	let result: OpResult = { schema: layout as SheetSchema, selection: repeaterPath };
	if (on) {
		if (existing.length > 0) return result;
		return {
			...insert(layout, repeaterPath, "content", repeater.content?.length ?? 0, {
				type: "button",
				label: "×",
				on_click: { row: "remove" },
			}),
			selection: repeaterPath,
		};
	}
	// Last first, so earlier paths stay valid as siblings shift.
	for (const relative of [...existing].reverse()) {
		result = remove(result.schema, [...repeaterPath, ...relative]);
	}
	return { ...result, selection: repeaterPath };
}
