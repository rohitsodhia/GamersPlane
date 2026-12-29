// Takes a renamed field's, collapsible's, or grid row's references along. Refs
// are matched by what they resolve to before the rename, never by their text.
// The sites and their scopes follow `api/src/app/sheet_templates/layout_refs.py`.

import { type NodePath, pathKey, ROOT_SLOT } from "../-components/node-path";
import { parseTemplate, TemplateError } from "../-components/roll";
import { isNode, type ScopeKeys } from "../-components/scope-keys";
import type { SheetElement, SheetSchema } from "../-components/types";
import {
	ANY,
	isLoopRef,
	namesFor,
	type RefContext,
	type RefStep,
	refContext,
	resolve,
	type Segment,
	splitRef,
	startOf,
	Unresolved,
	walkPath,
} from "./field-refs";
import { scopeOf } from "./names";
import { getNode, type Layout, setIn } from "./paths";

export interface RenameSummary {
	from: string;
	to: string;
	/** How many refs, toggle targets, and option values changed. */
	updated: number;
	/** Whether a dropdown's option values changed. */
	options: boolean;
	/** The blocks holding something that couldn't follow. */
	missed: SheetElement[];
}

type Renamed = { from: string; to: string } & (
	| { kind: "node"; node: SheetElement }
	| { kind: "row"; grid: SheetElement }
);

// The API's limit on how many paths one ref may spell.
const MAX_COMBINATIONS = 10_000;

const isName = (value: unknown): value is string =>
	typeof value === "string" && value !== "";

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const recordOf = (value: unknown): Record<string, unknown> | null =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;

/** What changing `key` on the node at `path` renamed, if refs can name it. */
function renamedBy(
	before: Layout,
	after: Layout,
	path: NodePath,
	key: string,
): Renamed | null {
	const node = getNode(before, path);
	const next = getNode(after, path);
	if (!node || !next) return null;
	const was = recordOf(node)?.[key];
	const is = recordOf(next)?.[key];

	if (key === "name") {
		return isName(was) && isName(is) && was !== is
			? { kind: "node", node, from: was, to: is }
			: null;
	}
	// A grid keeps the last row of a repeated key, so only that one is referred to.
	if (key === "key" && node.type === "grid_row") {
		const grid = getNode(before, path.slice(0, -2));
		if (grid?.type !== "grid" || !isName(was) || !isName(is) || was === is) {
			return null;
		}
		const holder = listOf(grid.content)
			.filter((row) => recordOf(row)?.type === "grid_row" && recordOf(row)?.key === was)
			.at(-1);
		return holder === node ? { kind: "row", grid, from: was, to: is } : null;
	}
	if (key === "items" && node.type === "template_grid") {
		const old = listOf(was).map(recordOf);
		const items = listOf(is).map(recordOf);
		if (old.length !== items.length) return null;
		const changed = old.flatMap((item, i) => (item?.key === items[i]?.key ? [] : [i]));
		if (changed.length !== 1) return null;
		const [index] = changed;
		const from = old[index]?.key;
		const to = items[index]?.key;
		if (!isName(from) || !isName(to) || old[index]?.id !== items[index]?.id) {
			return null;
		}
		if (old.slice(index + 1).some((item) => item?.key === from)) return null;
		return { kind: "row", grid: node, from, to };
	}
	return null;
}

const namesRenamed = (step: RefStep, renamed: Renamed) =>
	renamed.kind === "node"
		? step.kind === "field" && step.node === renamed.node
		: step.kind === "row" && step.grid === renamed.grid && step.key === renamed.from;

const holds = (scope: ScopeKeys, node: SheetElement) =>
	[...scope.values()].some((field) => "node" in field && field.node === node);

/** Whether free text at `step` could be spelling the renamed thing. */
function couldName(
	step: Extract<RefStep, { kind: "any" }>,
	after: string | null | undefined,
	renamed: Renamed,
): boolean {
	const { grid, row } = step;
	if (!grid) return false;
	if (renamed.kind === "row") return !row && grid.node === renamed.grid;
	if (row) return holds(row, renamed.node);
	return (
		(after === renamed.from || after === ANY || after === undefined) &&
		[...grid.rows.values()].some(({ scope }) => holds(scope, renamed.node))
	);
}

/** Where a `$(…)` segment's names come from: a select, or a loop's `items` key. */
interface Source {
	owner: SheetElement;
	/** The `items` key; `null` for a select. */
	key: string | null;
}

interface Choice {
	names: (string | null)[];
	source?: Source;
	/** The `$(…)` doesn't resolve at all, so there's nothing to report past it. */
	broken?: boolean;
}

function choicesFor(segment: Segment, context: RefContext): Choice {
	if (typeof segment === "string") return { names: [segment] };
	const { inner } = segment;
	try {
		const names = namesFor(inner, context);
		if (inner.startsWith("$item.")) {
			const owner = context.loop?.node;
			const key = inner.slice("$item.".length);
			return { names, source: owner && { owner, key } };
		}
		const field = resolve(inner, context);
		if (field?.kind !== "value" || field.node.type !== "select") return { names };
		return { names, source: { owner: field.node, key: null } };
	} catch (err) {
		if (!(err instanceof Unresolved)) throw err;
		return { names: [ANY], broken: true };
	}
}

/** Whether uses of a source's old value name the renamed thing, something else, or both. */
interface Usage {
	source: Source;
	renamed: boolean;
	other: boolean;
}

interface Follow {
	renamed: Renamed;
	usages: Map<SheetElement, Map<string | null, Usage>>;
	/** Blocks with something that couldn't follow, by path key. */
	missed: Set<string>;
}

function usageOf({ usages }: Follow, source: Source): Usage {
	const byKey = usages.get(source.owner) ?? new Map<string | null, Usage>();
	usages.set(source.owner, byKey);
	const usage = byKey.get(source.key) ?? { source, renamed: false, other: false };
	byKey.set(source.key, usage);
	return usage;
}

const joinRef = (segments: Segment[]) =>
	segments
		.map((segment) => (typeof segment === "string" ? segment : `$(${segment.inner})`))
		.join(".");

/** `ref`, as it should read after the rename. */
function followRef(
	ref: string,
	context: RefContext,
	holder: NodePath,
	follow: Follow,
): string {
	if (isLoopRef(ref)) return ref;
	const { renamed } = follow;
	let all: Segment[];
	let start: ReturnType<typeof startOf>;
	try {
		all = splitRef(ref);
		start = startOf(all, context);
	} catch (err) {
		if (!(err instanceof Unresolved)) throw err;
		return ref;
	}
	const { scope, segments, where } = start;
	const offset = all.length - segments.length;
	const next = all.map((segment) => {
		if (typeof segment === "string") return segment;
		const inner = followRef(segment.inner, context, holder, follow);
		return inner === segment.inner ? segment : { inner };
	});

	const choices = segments.map((segment) => choicesFor(segment, context));
	const count = choices.reduce((total, { names }) => total * names.length, 1);
	if (count > MAX_COMBINATIONS) {
		follow.missed.add(pathKey(holder));
	} else {
		const combinations = choices.reduce<(string | null)[][]>(
			(all, { names }) => all.flatMap((so) => names.map((name) => [...so, name])),
			[[]],
		);
		const seen = segments.map(() => ({ renamed: false, other: false }));
		const broken = choices.some((choice) => choice.broken);
		const walks = combinations.map((names) => {
			const trace: RefStep[] = [];
			try {
				walkPath(scope, names, where, trace);
			} catch (err) {
				if (!(err instanceof Unresolved)) throw err;
				return { names, trace, resolves: false };
			}
			return { names, trace, resolves: true };
		});
		// A ref that's broken either way still has its good leading segments followed.
		const anyResolves = walks.some((walk) => walk.resolves);
		for (const { names, trace, resolves } of walks) {
			if (anyResolves && !resolves) continue;
			trace.forEach((step, i) => {
				if (step.kind === "any") {
					if (!broken && couldName(step, names[i + 1], renamed)) {
						follow.missed.add(pathKey(holder));
					}
					return;
				}
				const hit = namesRenamed(step, renamed);
				const { source } = choices[i];
				if (typeof segments[i] === "string") {
					seen[i][hit ? "renamed" : "other"] = true;
				} else if (resolves && source && names[i] === renamed.from) {
					usageOf(follow, source)[hit ? "renamed" : "other"] = true;
				}
			});
		}
		seen.forEach(({ renamed: hit, other }, i) => {
			if (!hit) return;
			if (other) follow.missed.add(pathKey(holder));
			else next[offset + i] = renamed.to;
		});
	}
	return next.every((segment, i) => segment === all[i]) ? ref : joinRef(next);
}

/** A `${ref}` template with its refs followed; the text around them is untouched. */
function followTemplate(
	template: string,
	followOne: (ref: string) => string,
): { value: string; changed: number } {
	let refs: string[];
	try {
		refs = parseTemplate(template).flatMap((part) => ("ref" in part ? [part.ref] : []));
	} catch (err) {
		if (!(err instanceof TemplateError)) throw err;
		return { value: template, changed: 0 };
	}
	let value = "";
	let copied = 0;
	let pos = 0;
	let changed = 0;
	for (const ref of refs) {
		// A ref is trimmed, so it starts somewhere after its `${`.
		const start = template.indexOf(ref, template.indexOf("${", pos) + 2);
		pos = start + ref.length;
		const next = followOne(ref);
		if (next === ref) continue;
		value += template.slice(copied, start) + next;
		copied = pos;
		changed += 1;
	}
	return { value: value + template.slice(copied), changed };
}

interface Edit {
	path: NodePath;
	value: unknown;
}

interface Found {
	paths: Map<SheetElement, NodePath>;
	edits: Edit[];
	updated: number;
}

/** Follows every ref the node at `path` holds. */
function followNode(
	layout: Layout,
	node: SheetElement,
	path: NodePath,
	follow: Follow,
	found: Found,
) {
	const record = node as unknown as Record<string, unknown>;
	const contexts = new Map<Parameters<typeof refContext>[2], RefContext>();
	const contextFor = (key: Parameters<typeof refContext>[2]) => {
		const context = contexts.get(key) ?? refContext(layout, path, key);
		contexts.set(key, context);
		return context;
	};
	const one = (ref: string, key: Parameters<typeof refContext>[2]) =>
		followRef(ref, contextFor(key), path, follow);
	const edit = (at: NodePath, value: unknown, count = 1) => {
		found.edits.push({ path: [...path, ...at], value });
		found.updated += count;
	};

	const formula = (
		expr: unknown,
		at: NodePath,
		key: "formula" | "styling" = "formula",
	) => {
		const term = recordOf(expr);
		if (!term) return;
		if (typeof term.ref === "string") {
			const ref = one(term.ref, key);
			if (ref !== term.ref) edit([...at, "ref"], ref);
			return;
		}
		listOf(term.args).forEach((arg, i) => {
			formula(arg, [...at, "args", i], key);
		});
	};

	const roll = (at: "roll" | "label_roll") => {
		const spec = recordOf(record[at]);
		for (const key of ["dice", "reason"]) {
			const template = spec?.[key];
			if (typeof template !== "string") continue;
			const { value, changed } = followTemplate(template, (ref) => one(ref, at));
			if (changed > 0) edit([at, key], value, changed);
		}
	};

	for (const [name, expr] of Object.entries(recordOf(record.class_when) ?? {})) {
		formula(expr, ["class_when", name], "styling");
	}
	listOf(record.style_when).forEach((rule, i) => {
		formula(recordOf(rule)?.when, ["style_when", i, "when"], "styling");
	});

	if (node.type === "loop") {
		if (record.items == null) formula(record.count, ["count"]);
		return;
	}
	roll("roll");
	if (node.type === "template_grid") roll("label_roll");
	if (node.type === "text") formula(record.formula, ["formula"]);
	if (node.type === "button") {
		const action = recordOf(record.on_click);
		if (action && typeof action.set === "string") {
			const set = one(action.set, "formula");
			if (set !== action.set) edit(["on_click", "set"], set);
			formula(action.to, ["on_click", "to"]);
		}
	}
}

/** Visits what the renderer draws, noting where each node sits. */
function visitNodes(
	nodes: unknown,
	listPath: NodePath,
	visit: (node: SheetElement, path: NodePath) => void,
) {
	listOf(nodes).forEach((entry, index) => {
		if (!isNode(entry)) return;
		const node = entry;
		const path = [...listPath, index];
		const record = node as unknown as Record<string, unknown>;
		visit(node, path);
		if (node.type === "grid") {
			// Their own `class_when` / `style_when` are ignored by the renderer.
			listOf(record.content).forEach((child, i) => {
				const type = recordOf(child)?.type;
				if (type !== "grid_header" && type !== "grid_row") return;
				const at = [...path, "content", i, "content"];
				visitNodes(recordOf(child)?.content, at, visit);
			});
			return;
		}
		for (const slot of ["header", "content", "template"]) {
			visitNodes(record[slot], [...path, slot], visit);
		}
	});
}

/** A toggle pairs with its collapsible by name within one value scope. */
function followToggles(
	layout: Layout,
	renamed: Extract<Renamed, { kind: "node" }>,
	found: Found,
) {
	const scopeKey = (path: NodePath) => pathKey(scopeOf(layout, path.slice(0, -1)).list);
	const at = found.paths.get(renamed.node);
	if (!at) return;
	const scope = scopeKey(at);
	const nodes = [...found.paths].filter(([, path]) => scopeKey(path) === scope);
	const first = nodes.find(
		([node]) =>
			node.type === "collapsible" &&
			(node === renamed.node || node.name === renamed.from),
	);
	if (first?.[0] !== renamed.node) return;
	for (const [node, path] of nodes) {
		if (node.type === "collapsible-toggle" && node.target === renamed.from) {
			found.edits.push({ path: [...path, "target"], value: renamed.to });
			found.updated += 1;
		}
	}
}

/** Rewrites the option values that spell the renamed thing. */
function followOptions(follow: Follow, found: Found): boolean {
	const { from, to } = follow.renamed;
	let options = false;
	for (const byKey of follow.usages.values()) {
		for (const { source, renamed, other } of byKey.values()) {
			const path = found.paths.get(source.owner);
			if (!renamed || !path) continue;
			const record = source.owner as unknown as Record<string, unknown>;
			const { key } = source;
			if (other) {
				follow.missed.add(pathKey(path));
			} else if (key !== null) {
				listOf(record.items).forEach((item, i) => {
					if (recordOf(item)?.[key] !== from) return;
					found.edits.push({ path: [...path, "items", i, key], value: to });
					found.updated += 1;
				});
			} else {
				const values = listOf(record.values);
				const storedBy = (option: unknown) =>
					recordOf(option) ? recordOf(option)?.value : option;
				if (values.some((option) => storedBy(option) === to)) {
					follow.missed.add(pathKey(path));
					continue;
				}
				const next = values.map((option) => {
					if (storedBy(option) !== from) return option;
					const pair = recordOf(option);
					return pair ? { ...pair, value: to } : to;
				});
				found.edits.push({ path: [...path, "values"], value: next });
				if (record.default === from) {
					found.edits.push({ path: [...path, "default"], value: to });
				}
				found.updated += 1;
				options = true;
			}
		}
	}
	return options;
}

/**
 * `after` is `before` with `key` changed on the node at `path`. When that renamed
 * something, returns `after` with the references following, and what happened;
 * `refs` is absent when there was nothing to follow.
 */
export function followRename(
	before: Layout,
	after: SheetSchema,
	path: NodePath,
	key: string,
): { schema: SheetSchema; refs?: RenameSummary } {
	const renamed = renamedBy(before, after, path, key);
	if (!renamed) return { schema: after };

	const follow: Follow = { renamed, usages: new Map(), missed: new Set() };
	const found: Found = { paths: new Map(), edits: [], updated: 0 };
	visitNodes(before[ROOT_SLOT], [ROOT_SLOT], (node, at) => {
		found.paths.set(node, at);
		followNode(before, node, at, follow, found);
	});
	if (renamed.kind === "node" && renamed.node.type === "collapsible") {
		followToggles(before, renamed, found);
	}
	const options = followOptions(follow, found);
	if (found.updated === 0 && follow.missed.size === 0) return { schema: after };

	let schema = after;
	for (const edit of found.edits) {
		schema = setIn(schema, edit.path, edit.value) as SheetSchema;
	}
	const missed = [...found.paths.values()]
		.filter((at) => follow.missed.has(pathKey(at)))
		.flatMap((at) => getNode(schema, at) ?? []);
	const { from, to } = renamed;
	return {
		schema,
		refs: { from, to, updated: found.updated, options, missed },
	};
}
