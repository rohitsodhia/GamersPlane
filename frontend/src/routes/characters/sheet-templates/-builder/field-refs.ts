// What a `${ref}` can name from a given place in a layout. `refProblem` follows
// `api/src/app/sheet_templates/layout_refs.py`; keep the two in step.

import { type NodePath, ROOT_SLOT } from "../-components/node-path";
import {
	type FieldEntry,
	gridRowNodes,
	type ScopeKeys,
	scopeKeysFor,
} from "../-components/scope-keys";
import type {
	GridElement,
	SheetElement,
	TemplateGridElement,
} from "../-components/types";
import { namedFieldIndex } from "./group-field";
import { CHILD_KEYS, getAt, getNode, type Layout } from "./paths";

interface Loop {
	node: SheetElement;
	/** The `items` entries, or `null` for a `count` loop. */
	items: Record<string, unknown>[] | null;
}

export interface RefContext {
	layout: Layout;
	root: ScopeKeys;
	/** The enclosing repeater / grid row's scope, or `null` outside any row. */
	row: ScopeKeys | null;
	/** The nearest enclosing loop, or `null`. */
	loop: Loop | null;
}

export interface FieldRef {
	ref: string;
	label?: string;
	node: SheetElement;
}

export interface FieldGroup {
	id: "row" | "loop" | "sheet";
	title: string;
	/** `node` is absent for loop values, which aren't fields. */
	fields: (Omit<FieldRef, "node"> & { node?: SheetElement })[];
}

const asList = (value: unknown): SheetElement[] =>
	Array.isArray(value)
		? value.filter(
				(node): node is SheetElement => typeof node === "object" && node !== null,
			)
		: [];

const scopeOfList = (nodes: unknown) =>
	scopeKeysFor(Array.isArray(nodes) ? (nodes as SheetElement[]) : [], {
		quiet: true,
	});

const loopOf = (node: SheetElement): Loop => {
	const { items } = node as { items?: unknown };
	return {
		node,
		items: Array.isArray(items)
			? items.filter(
					(item): item is Record<string, unknown> =>
						typeof item === "object" && item !== null,
				)
			: null,
	};
};

/**
 * The scopes a `roll`, `label_roll`, or `formula` on the node at `path` reads
 * from. `styling` is `class_when` / `style_when`, which a `loop` reads from
 * inside itself, unlike its `count`.
 */
export function refContext(
	layout: Layout,
	path: NodePath,
	key: "roll" | "label_roll" | "formula" | "styling",
): RefContext {
	const context: RefContext = {
		layout,
		root: scopeOfList(getAt(layout, [ROOT_SLOT])),
		row: null,
		loop: null,
	};
	for (let end = 2; end < path.length; end += 2) {
		const node = getNode(layout, path.slice(0, end));
		const slot = path[end];
		if (!node) continue;
		if (node.type === "loop" && slot === "content") context.loop = loopOf(node);
		else if (node.type === "repeater" && slot === "content") {
			context.row = scopeOfList(node.content);
		} else if (node.type === "template_grid" && slot === "template") {
			context.row = scopeOfList(node.template);
		} else if (
			node.type === "grid_row" &&
			slot === "content" &&
			// Anywhere else a row is drawn as a plain container, with no scope of its own.
			getNode(layout, path.slice(0, end - 2))?.type === "grid"
		) {
			context.row = scopeOfList(node.content);
		}
	}
	if (key === "label_roll") {
		const grid = getNode(layout, path);
		if (grid?.type === "template_grid") context.row = scopeOfList(grid.template);
	}
	if (key === "styling") {
		const node = getNode(layout, path);
		if (node?.type === "loop") context.loop = loopOf(node);
	}
	return context;
}

const labelTextIn = (nodes: SheetElement[]) => {
	const label = nodes.find((node) => node.type === "label" || node.type === "text");
	return label && "text" in label && typeof label.text === "string"
		? label.text
		: undefined;
};

/** Each field's label: the text of the `label` its group ties to it. */
function groupLabels(layout: Layout): Map<SheetElement, string> {
	const labels = new Map<SheetElement, string>();
	const visit = (nodes: unknown) => {
		for (const node of asList(nodes)) {
			const record = node as unknown as Record<string, unknown>;
			if (node.type === "group") {
				const content = asList(node.content);
				const target = content[namedFieldIndex({ ...node, content })];
				const label = labelTextIn(content.filter((child) => child.type === "label"));
				if (target && label) labels.set(target, label);
			}
			for (const key of CHILD_KEYS) visit(record[key]);
		}
	};
	visit(layout.elements);
	return labels;
}

/** Each grid row's label, by row key: an item's label, or a row's first literal text. */
function rowLabels(
	node: GridElement | TemplateGridElement,
): Map<string, string | undefined> {
	if (node.type === "template_grid") {
		return new Map((node.items ?? []).map((item) => [item.key, item.label]));
	}
	return new Map(
		gridRowNodes(node).map((row) => [row.key, labelTextIn(row.nodes.slice(0, 1))]),
	);
}

/**
 * Everything a ref can name, grouped. Repeater rows are only reachable from
 * inside them, as `$row.…`.
 */
export function availableRefs(context: RefContext): FieldGroup[] {
	const labels = groupLabels(context.layout);
	const walk = (
		scope: ScopeKeys,
		prefix: string,
		rowLabel: string | undefined,
		out: FieldRef[],
	) => {
		for (const [name, entry] of scope) {
			if (entry.kind === "value") {
				const label = [rowLabel, labels.get(entry.node)].filter(Boolean).join(", ");
				out.push({
					ref: `${prefix}${name}`,
					label: label || undefined,
					node: entry.node,
				});
			} else if (entry.kind === "grid") {
				const names = rowLabels(entry.node);
				for (const [rowKey, row] of entry.rows) {
					walk(row.scope, `${prefix}${name}.${rowKey}.`, names.get(rowKey), out);
				}
			}
		}
	};

	const groups: FieldGroup[] = [];
	if (context.row) {
		const fields: FieldRef[] = [];
		walk(context.row, "$row.", undefined, fields);
		groups.push({ id: "row", title: "This row", fields });
	}
	if (context.loop) {
		const keys = new Set(
			(context.loop.items ?? []).flatMap((item) => Object.keys(item)),
		);
		groups.push({
			id: "loop",
			title: "Loop",
			fields: [{ ref: "$index" }, ...[...keys].map((key) => ({ ref: `$item.${key}` }))],
		});
	}
	const sheet: FieldRef[] = [];
	walk(context.root, "", undefined, sheet);
	groups.push({ id: "sheet", title: "Sheet", fields: sheet });
	return groups.filter((group) => group.fields.length > 0);
}

export class Unresolved extends Error {}

export type Segment = string | { inner: string };

// A dynamic segment whose value can be any text: the path can't be checked past it.
export const ANY = null;

// Every path a dynamic ref can spell is checked, and they multiply per segment.
const MAX_COMBINATIONS = 10_000;

export function splitRef(ref: string): Segment[] {
	const segments: Segment[] = [];
	let i = 0;
	while (true) {
		if (ref.startsWith("$(", i)) {
			const close = ref.indexOf(")", i);
			if (close === -1) throw new Unresolved("a '$(' is never closed");
			const inner = ref.slice(i + 2, close);
			if (inner === "") throw new Unresolved("'$()' is empty; put a ref inside it");
			if (inner.includes("$(")) throw new Unresolved("'$(...)' can't be nested");
			segments.push({ inner });
			i = close + 1;
			if (i === ref.length) return segments;
			if (ref[i] !== ".") throw new Unresolved("'$(...)' must be a whole segment");
		} else {
			const dot = ref.indexOf(".", i);
			const name = ref.slice(i, dot === -1 ? undefined : dot);
			if (name === "") throw new Unresolved("it has an empty segment");
			if (name.includes("$(")) {
				throw new Unresolved("'$(...)' must be a whole segment");
			}
			segments.push(name);
			if (dot === -1) return segments;
			i = dot;
		}
		i += 1;
	}
}

/** The scope a ref's `segments` are looked up in, past any `$row`. */
export function startOf(segments: Segment[], context: RefContext) {
	const head = segments[0];
	if (head === "$row") {
		if (!context.row) {
			throw new Unresolved("'$row' is only available inside a repeater or grid row");
		}
		if (segments.length === 1) {
			throw new Unresolved("name a field after '$row' (e.g. '$row.score')");
		}
		return {
			head,
			scope: context.row,
			segments: segments.slice(1),
			where: "in this row",
		};
	}
	if (head === "$item") {
		throw new Unresolved("name a key after '$item' (e.g. '$item.value')");
	}
	if (typeof head === "string" && head.startsWith("$")) {
		throw new Unresolved(`'${head}' isn't a known '$' ref ($row, $item, $index)`);
	}
	return { head, scope: context.root, segments, where: "at the template root" };
}

/**
 * The scope `ref` is looked up in, and every list of names its `$(…)` segments
 * can make it stand for.
 */
function expand(ref: string, context: RefContext) {
	const { head, scope, segments, where } = startOf(splitRef(ref), context);
	const choices = segments.map((segment) =>
		typeof segment === "string" ? [segment] : namesFor(segment.inner, context),
	);
	const count = choices.reduce((total, options) => total * options.length, 1);
	if (count > MAX_COMBINATIONS) {
		throw new Unresolved(
			`its '$(...)' segments can spell ${count.toLocaleString("en-US")} paths, and at most ${MAX_COMBINATIONS.toLocaleString("en-US")} can be checked; use fewer segments or options`,
		);
	}
	const combinations = choices.reduce<(string | null)[][]>(
		(all, options) => all.flatMap((so) => options.map((name) => [...so, name])),
		[[]],
	);
	return { head, segments, scope, where, combinations };
}

export const isLoopRef = (ref: string) => ref === "$index" || ref.startsWith("$item.");

/** The field `ref` names, or `null` for a loop value or a path hidden by `$(…)`. */
export function resolve(ref: string, context: RefContext): FieldEntry | null {
	if (isLoopRef(ref)) {
		checkLoopRef(ref, context);
		return null;
	}
	const { head, segments, scope, where, combinations } = expand(ref, context);
	let field: FieldEntry | null = null;
	for (const names of combinations) {
		try {
			field = walkPath(scope, names, where);
		} catch (err) {
			if (!(err instanceof Unresolved)) throw err;
			let reason = err.message;
			if (
				typeof head === "string" &&
				scope === context.root &&
				context.row?.has(head)
			) {
				reason = `${reason} (to read this row's field, use '$row.${ref}')`;
			}
			throw new Unresolved(pickedWhen(segments, names) + reason);
		}
	}
	return field;
}

function checkLoopRef(ref: string, { loop }: RefContext): void {
	if (!loop) throw new Unresolved("it's only available inside a loop");
	if (ref === "$index") return;
	const key = ref.slice("$item.".length);
	if (!loop.items) {
		throw new Unresolved("the enclosing loop uses 'count', so it has no items");
	}
	if (!loop.items.some((item) => Object.hasOwn(item, key))) {
		throw new Unresolved(`no entry in the enclosing loop's items has a '${key}' key`);
	}
}

/** A select's non-blank option values. */
function optionValues(node: SheetElement): string[] {
	const values: unknown = node.type === "select" ? node.values : [];
	return (Array.isArray(values) ? values : [])
		.map((option) =>
			typeof option === "object" && option !== null
				? (option as { value?: unknown }).value
				: option,
		)
		.filter((value): value is string => typeof value === "string" && value !== "");
}

/** Every name `$(inner)` can stand for, or `[ANY]` when its value is free text. */
export function namesFor(inner: string, context: RefContext): (string | null)[] {
	let field: FieldEntry | null;
	try {
		field = resolve(inner, context);
	} catch (err) {
		if (!(err instanceof Unresolved)) throw err;
		throw new Unresolved(`in '$(${inner})': ${err.message}`);
	}
	if (inner === "$index") {
		throw new Unresolved("'$index' is a number, so it can't be used in '$(...)'");
	}
	if (inner.startsWith("$item.")) {
		const key = inner.slice("$item.".length);
		const names = [
			...new Set(
				(context.loop?.items ?? [])
					.map((item) => item[key])
					.filter((name): name is string => typeof name === "string" && name !== ""),
			),
		];
		if (names.length === 0) {
			throw new Unresolved(`no '${key}' in the enclosing loop's items is a name`);
		}
		return names;
	}
	if (field?.kind !== "value") return [ANY];
	const { type } = field.node;
	if (type === "input" || type === "textarea") return [ANY];
	if (type === "select") {
		const options = optionValues(field.node);
		if (options.length === 0) {
			throw new Unresolved(`'${inner}' has no options to use in '$(...)'`);
		}
		return options;
	}
	const what = type === "checkbox" ? "checkbox" : "computed value";
	throw new Unresolved(`'${inner}' is a ${what}, so it can't be used in '$(...)'`);
}

function pickedWhen(segments: Segment[], names: (string | null)[]): string {
	const picked = segments.flatMap((segment, i) =>
		typeof segment !== "string" && names[i] !== ANY
			? [`'${segment.inner}' is '${names[i]}'`]
			: [],
	);
	return picked.length > 0 ? `when ${picked.join(" and ")}: ` : "";
}

type GridEntry = Extract<FieldEntry, { kind: "grid" }>;

/** What one segment of a path names. */
export type RefStep =
	| { kind: "field"; node: SheetElement | null }
	| { kind: "row"; grid: SheetElement; key: string }
	/** Free text: `grid` is the one it sits in, `row` unset when it picks the row. */
	| { kind: "any"; grid?: GridEntry; row?: ScopeKeys };

/** `trace` collects a step per segment, as far as the path can be followed. */
export function walkPath(
	scope: ScopeKeys,
	names: (string | null)[],
	where: string,
	trace?: RefStep[],
	within?: { grid: GridEntry; row: ScopeKeys },
): FieldEntry | null {
	const [head, ...rest] = names;
	if (head === ANY) {
		trace?.push({ kind: "any", ...within });
		return null;
	}
	const field = scope.get(head);
	if (!field) throw new Unresolved(`there's no field named '${head}' ${where}`);
	trace?.push({
		kind: "field",
		node: field.kind === "repeater" ? null : field.node,
	});
	if (field.kind === "value") {
		if (rest.length > 0) {
			throw new Unresolved(`'${head}' is a single field, not a grid`);
		}
		return field;
	}
	if (field.kind === "repeater") {
		throw new Unresolved(`'${head}' is a repeater; refs can't read into its rows`);
	}
	if (rest.length === 0) {
		throw new Unresolved(
			`'${head}' is a grid; name a row and a field ('${head}.<row>.<field>')`,
		);
	}
	const [rowKey, ...inRow] = rest;
	if (rowKey === ANY) {
		trace?.push({ kind: "any", grid: field });
		return null;
	}
	const row = field.rows.get(rowKey);
	if (!row) throw new Unresolved(`grid '${head}' has no row '${rowKey}'`);
	trace?.push({ kind: "row", grid: field.node, key: rowKey });
	if (inRow.length === 0) {
		throw new Unresolved(`'${head}.${rowKey}' is a grid row; name a field in it`);
	}
	return walkPath(row.scope, inRow, `in row '${rowKey}' of grid '${head}'`, trace, {
		grid: field,
		row: row.scope,
	});
}

/**
 * Every field `ref` could read, across all the options of its `$(…)` segments.
 * Names that don't resolve are skipped, as is anything past a free-text one.
 */
export function refTargets(ref: string, context: RefContext): SheetElement[] {
	if (isLoopRef(ref)) return [];
	const nodes: SheetElement[] = [];
	try {
		const { scope, where, combinations } = expand(ref, context);
		for (const names of combinations) {
			try {
				const field = walkPath(scope, names, where);
				if (field?.kind === "value") nodes.push(field.node);
			} catch (err) {
				if (!(err instanceof Unresolved)) throw err;
			}
		}
	} catch (err) {
		if (!(err instanceof Unresolved)) throw err;
	}
	return nodes;
}

/** Why `ref` doesn't resolve from `context`, or `null` when it does. */
export function refProblem(ref: string, context: RefContext): string | null {
	try {
		resolve(ref, context);
		return null;
	} catch (err) {
		if (err instanceof Unresolved) return err.message;
		throw err;
	}
}
