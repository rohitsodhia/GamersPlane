// Everything wrong with a template, per block. Errors are what publishing
// refuses; keep them in step with `layout_validation.py` and `layout_refs.py`
// in api/src/app/sheet_templates. Warnings are things that publish but don't work.

import type { SystemList } from "#/queries/autocomplete";
import { LIST_KEY_PATTERN } from "#/queries/autocomplete-acp";
import { CONTROL_TYPES } from "../-components/control-types";
import { isOpName, OP_ARITY } from "../-components/formula";
import { type NodePath, pathKey, ROOT_SLOT } from "../-components/node-path";
import { parseTemplate, rollTemplateError, TemplateError } from "../-components/roll";
import type { SheetElement } from "../-components/types";
import { takesConditions } from "./descriptors";
import { isLoopRef, type RefContext, refContext, refProblem } from "./field-refs";
import { cycleFinder } from "./formula-cycles";
import { isComputed } from "./group-field";
import { keyError, nameError } from "./names";
import type { Layout } from "./paths";
import {
	collectRequired,
	REQUIRED_FIELDS,
	REQUIRED_NAMES,
	requiredLabel,
} from "./required";

export type ProblemLevel = "error" | "warning";

export interface Problem {
	/** `null` for a problem with the template as a whole. */
	path: NodePath | null;
	level: ProblemLevel;
	message: string;
}

type Report = (path: NodePath, message: string, level?: ProblemLevel) => void;

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** The objects in `list`, each with its path; anything else is skipped. */
function entries(list: unknown, listPath: NodePath): [Json, NodePath][] {
	if (!Array.isArray(list)) return [];
	return list.flatMap((node, index): [Json, NodePath][] =>
		isRecord(node) ? [[node, [...listPath, index]]] : [],
	);
}

const asElement = (node: Json) => node as unknown as SheetElement;

const NAMED_TYPES: ReadonlySet<unknown> = new Set([
	...CONTROL_TYPES,
	"repeater",
	"grid",
	"template_grid",
]);

const holdsValue = (node: Json) =>
	NAMED_TYPES.has(node["type"]) || isComputed(asElement(node));

const isBlank = (key: unknown): boolean => typeof key !== "string" || key.trim() === "";

/** `"1 and 3"`, `"1, 2, and 3"`. */
const listed = (items: (string | number)[]) =>
	new Intl.ListFormat("en-US", { type: "conjunction" }).format(items.map(String));

function missingName(node: Json): string {
	if (node["type"] === "repeater") return "This repeater needs a name.";
	if (node["type"] === "grid" || node["type"] === "template_grid") {
		return "This table needs a name.";
	}
	if (isComputed(asElement(node))) return "This calculated field needs a name.";
	return "This field needs a name.";
}

function checkName(node: Json, path: NodePath, report: Report) {
	const { name } = node;
	if (name === undefined || name === null) {
		if (holdsValue(node)) report(path, missingName(node));
		return;
	}
	if (typeof name !== "string") return;
	const invalid = nameError(name);
	if (invalid) report(path, `"${name}" can't be a name. ${invalid}`);
}

/** Positions of each value that `keys` holds more than once. */
function repeats(keys: (string | null)[]): [string, number[]][] {
	const positions = new Map<string, number[]>();
	keys.forEach((key, index) => {
		if (key === null) return;
		positions.set(key, [...(positions.get(key) ?? []), index]);
	});
	return [...positions].filter(([, at]) => at.length > 1);
}

// A blank key in a grid is found by two checks; the same text makes it one problem.
const MISSING_ROW_KEY = "This row needs a key.";

function checkGridRowKeys(node: Json, path: NodePath, report: Report) {
	const rows = entries(node["content"], [...path, "content"]).filter(
		([row]) => row["type"] === "grid_row",
	);
	for (const [row, rowPath] of rows) {
		if (isBlank(row["key"])) report(rowPath, MISSING_ROW_KEY);
	}
	const keys = rows.map(([row]) =>
		isBlank(row["key"]) ? null : (row["key"] as string),
	);
	for (const [key, at] of repeats(keys)) {
		for (const index of at) {
			report(
				rows[index][1],
				`${at.length} rows of this table use the key "${key}". Each row needs its own.`,
			);
		}
	}
}

function checkItemKeys(node: Json, path: NodePath, report: Report) {
	const { items } = node;
	if (!Array.isArray(items)) return;
	const keys = items.map((item, index) => {
		if (!isRecord(item)) return null;
		const { key } = item;
		if (isBlank(key)) {
			report(path, `Item ${index + 1} needs a key.`);
			return null;
		}
		const invalid = keyError(key as string);
		if (invalid) {
			report(path, `Item ${index + 1}: "${String(key)}" can't be a key. ${invalid}`);
		}
		return key as string;
	});
	for (const [key, at] of repeats(keys)) {
		report(
			path,
			`Items ${listed(at.map((index) => index + 1))} use the same key, "${key}". Each item needs its own.`,
		);
	}
}

function checkLoopKeys(node: Json, path: NodePath, report: Report) {
	const { items } = node;
	if (!Array.isArray(items)) return;
	items.forEach((item, index) => {
		if (!isRecord(item)) return;
		for (const key of Object.keys(item)) {
			const invalid = keyError(key);
			if (invalid) {
				report(path, `Item ${index + 1}: "${key}" can't be a key. ${invalid}`);
			}
		}
	});
}

function checkRollSyntax(node: Json, path: NodePath, report: Report) {
	const rolls: [string, unknown][] = [["Roll", node["roll"]]];
	if (node["type"] === "template_grid") {
		rolls.push(["Row label roll", node["label_roll"]]);
	}
	for (const [title, roll] of rolls) {
		if (!isRecord(roll)) continue;
		const { dice, reason, advantage } = roll;
		if (typeof dice === "string") {
			const invalid = rollTemplateError(dice, advantage === true);
			if (invalid) report(path, `${title} dice: ${invalid}.`);
		}
		if (typeof reason === "string") {
			try {
				parseTemplate(reason);
			} catch (err) {
				if (!(err instanceof TemplateError)) throw err;
				report(path, `${title} reason: ${err.message}.`);
			}
		}
	}
}

function hasConditions({ class_when, style_when }: Json): boolean {
	return (
		(isRecord(class_when) && Object.keys(class_when).length > 0) ||
		(Array.isArray(style_when) && style_when.length > 0)
	);
}

function checkAutocomplete(
	node: Json,
	path: NodePath,
	report: Report,
	systemLists: readonly SystemList[] | undefined,
) {
	if (!Object.hasOwn(node, "autocomplete")) return;
	const key = node["autocomplete"];
	if (node["type"] !== "input") {
		report(path, "Only a text field can have suggestions.");
	} else if (typeof key !== "string" || !LIST_KEY_PATTERN.test(key)) {
		const shown = typeof key === "string" ? key : JSON.stringify(key);
		report(
			path,
			`"${shown}" can't be a suggestion list key. Use up to 30 lowercase letters, digits, and underscores, starting with a letter.`,
		);
	} else if (node["value_type"] === "int") {
		report(path, "A whole number field can't have suggestions.");
	} else if (systemLists && !systemLists.some((list) => list.key === key)) {
		report(path, `This system has no suggestion list "${key}".`);
	}
}

const DRAWING_ORDER = ["header", "content", "template"] as const;

/** The rules that don't depend on where a node sits, over every node. */
function checkNodes(
	list: unknown,
	listPath: NodePath,
	report: Report,
	order: Map<string, number>,
	systemLists: readonly SystemList[] | undefined,
) {
	for (const [node, path] of entries(list, listPath)) {
		order.set(pathKey(path), order.size);
		checkName(node, path, report);
		checkAutocomplete(node, path, report, systemLists);
		if (
			node["type"] === "select" &&
			(node["values"] === undefined || node["values"] === null)
		) {
			report(path, "This select needs a list of options.");
		}
		if (node["type"] === "grid") checkGridRowKeys(node, path, report);
		if (node["type"] === "grid_row" && typeof node["key"] === "string") {
			const invalid = keyError(node["key"]);
			if (invalid) {
				report(
					path,
					isBlank(node["key"])
						? MISSING_ROW_KEY
						: `"${node["key"]}" can't be a key. ${invalid}`,
				);
			}
		}
		if (node["type"] === "template_grid") checkItemKeys(node, path, report);
		if (node["type"] === "loop") checkLoopKeys(node, path, report);
		checkRollSyntax(node, path, report);
		if (!takesConditions(asElement(node)) && hasConditions(node)) {
			report(
				path,
				"Conditional styles have no effect on a table row or header. Put them on the blocks inside it.",
				"warning",
			);
		}
		for (const key of DRAWING_ORDER) {
			checkNodes(node[key], [...path, key], report, order, systemLists);
		}
	}
}

/** One value scope: the root, a repeater's row template, or a table's row. */
interface Scope {
	fields: Map<string, NodePath[]>;
	collapsibles: Set<string>;
	toggles: { target: unknown; path: NodePath }[];
}

interface Walk {
	layout: Layout;
	report: Report;
	scopes: Scope[];
	computed: { path: NodePath; formula: unknown }[];
}

function newScope(walk: Walk): Scope {
	const scope = { fields: new Map(), collapsibles: new Set<string>(), toggles: [] };
	walk.scopes.push(scope);
	return scope;
}

function checkRef(
	walk: Walk,
	path: NodePath,
	title: string,
	ref: unknown,
	context: RefContext,
	target = false,
) {
	if (typeof ref !== "string") {
		walk.report(path, `${title}: a ref must be text.`);
		return;
	}
	const reason =
		target && isLoopRef(ref)
			? "a button can only set a field, not a loop value"
			: refProblem(ref, context);
	if (reason) {
		walk.report(path, `${title}: "${ref}" doesn't resolve: ${reason}.`);
	}
}

function checkFormula(
	walk: Walk,
	path: NodePath,
	title: string,
	expr: unknown,
	context: RefContext,
) {
	if (typeof expr === "number" || typeof expr === "boolean") return;
	if (isRecord(expr) && Object.hasOwn(expr, "ref")) {
		checkRef(walk, path, title, expr["ref"], context);
		return;
	}
	if (!isRecord(expr) || !Object.hasOwn(expr, "op")) {
		walk.report(
			path,
			`${title}: a formula must be a number, true or false, a ref, or an operation.`,
		);
		return;
	}
	const { op, args } = expr;
	if (!isOpName(op)) {
		const shown = typeof op === "string" ? op : JSON.stringify(op);
		walk.report(path, `${title}: unknown operator "${shown}".`);
		return;
	}
	if (!Array.isArray(args)) {
		walk.report(path, `${title}: "${op}" needs a list of arguments.`);
		return;
	}
	const { min, max } = OP_ARITY[op];
	if (args.length < min || args.length > max) {
		const wanted = min === max ? `${min}` : `at least ${min}`;
		const noun = min === 1 ? "argument" : "arguments";
		walk.report(path, `${title}: "${op}" takes ${wanted} ${noun}, not ${args.length}.`);
	}
	for (const arg of args) checkFormula(walk, path, title, arg, context);
}

function checkStyling(walk: Walk, node: Json, path: NodePath) {
	const context = refContext(walk.layout, path, "styling");
	const { class_when, style_when } = node;
	if (isRecord(class_when)) {
		for (const [token, expr] of Object.entries(class_when)) {
			checkFormula(walk, path, `Condition for class "${token}"`, expr, context);
		}
	}
	if (Array.isArray(style_when)) {
		style_when.forEach((rule, index) => {
			if (!isRecord(rule)) return;
			const title = `Conditional style ${index + 1}`;
			checkFormula(walk, path, title, rule["when"], context);
		});
	}
}

function checkRollRefs(
	walk: Walk,
	path: NodePath,
	title: string,
	roll: unknown,
	key: "roll" | "label_roll",
) {
	if (!isRecord(roll)) return;
	const context = refContext(walk.layout, path, key);
	for (const part of ["dice", "reason"]) {
		const template = roll[part];
		if (typeof template !== "string") continue;
		let refs: string[];
		try {
			refs = parseTemplate(template).flatMap((p) => ("ref" in p ? [p.ref] : []));
		} catch (err) {
			// `checkRollSyntax` reports it.
			if (err instanceof TemplateError) continue;
			throw err;
		}
		for (const ref of refs) {
			checkRef(walk, path, `${title} ${part}`, ref, context);
		}
	}
}

function checkClick(walk: Walk, path: NodePath, action: unknown) {
	if (!isRecord(action) || !Object.hasOwn(action, "set")) return;
	const context = refContext(walk.layout, path, "formula");
	checkRef(walk, path, "Field to set", action["set"], context, true);
	checkFormula(walk, path, "Value to set", action["to"], context);
}

/**
 * What the renderer draws, which is what refs are checked in and what value
 * scopes are made of.
 */
function visit(walk: Walk, list: unknown, listPath: NodePath, scope: Scope): void {
	for (const [node, path] of entries(list, listPath)) {
		const { type, name } = node;
		if (typeof name === "string") {
			if (holdsValue(node)) {
				scope.fields.set(name, [...(scope.fields.get(name) ?? []), path]);
			} else if (type === "collapsible") {
				scope.collapsibles.add(name);
			}
		}
		if (type === "collapsible-toggle") {
			scope.toggles.push({ target: node["target"], path });
		}

		if (type === "loop") {
			const { items, count } = node;
			const counted =
				(items === undefined || items === null) &&
				count !== undefined &&
				count !== null;
			if (counted) {
				const context = refContext(walk.layout, path, "formula");
				checkFormula(walk, path, "Count", count, context);
			}
			checkStyling(walk, node, path);
			visit(walk, node["content"], [...path, "content"], scope);
			continue;
		}

		checkStyling(walk, node, path);
		checkRollRefs(walk, path, "Roll", node["roll"], "roll");
		if (isComputed(asElement(node))) {
			const context = refContext(walk.layout, path, "formula");
			checkFormula(walk, path, "Formula", node["formula"], context);
			walk.computed.push({ path, formula: node["formula"] });
		} else if (type === "button") {
			checkClick(walk, path, node["on_click"]);
		}

		if (type === "repeater") {
			visit(walk, node["header"], [...path, "header"], scope);
			visit(walk, node["content"], [...path, "content"], newScope(walk));
		} else if (type === "template_grid") {
			visit(walk, node["header"], [...path, "header"], scope);
			const row = newScope(walk);
			checkRollRefs(walk, path, "Row label roll", node["label_roll"], "label_roll");
			visit(walk, node["template"], [...path, "template"], row);
		} else if (type === "grid") {
			for (const [child, childPath] of entries(node["content"], [...path, "content"])) {
				const inner = [...childPath, "content"];
				if (child["type"] === "grid_header") {
					visit(walk, child["content"], inner, scope);
				} else if (child["type"] === "grid_row") {
					visit(walk, child["content"], inner, newScope(walk));
				}
			}
		} else {
			visit(walk, node["content"], [...path, "content"], scope);
		}
	}
}

/** Reports the Name and Notes faults, returning the blocks that got one. */
function checkRequired(layout: Layout, report: Report, whole: Problem[]): Set<string> {
	const found = collectRequired(layout);
	const reported = new Set<string>();
	for (const name of REQUIRED_NAMES) {
		const { matches, conflicts } = found[name];
		const label = requiredLabel(name);
		const type = REQUIRED_FIELDS[name];
		for (const path of conflicts) {
			report(path, `The name "${name}" is only for the ${label} field, a ${type}.`);
			reported.add(pathKey(path));
		}
		if (matches.length > 1) {
			for (const path of matches) {
				report(
					path,
					`${matches.length} fields are named "${name}". A template has only one ${label} field.`,
				);
				reported.add(pathKey(path));
			}
		}
		if (matches.length === 0 && conflicts.length === 0) {
			whole.push({
				path: null,
				level: "error",
				message: `The template needs a ${label} field: a ${type} named "${name}", outside any table, repeater, or loop.`,
			});
		}
	}
	return reported;
}

function checkScope(scope: Scope, report: Report, required: Set<string>) {
	for (const [name, paths] of scope.fields) {
		if (paths.length < 2) continue;
		for (const path of paths) {
			if (required.has(pathKey(path))) continue;
			report(
				path,
				`${paths.length} fields here are named "${name}". Each needs its own name.`,
			);
		}
	}
	for (const { target, path } of scope.toggles) {
		if (typeof target !== "string" || target === "") {
			report(path, "This toggle has no collapsible to open.", "warning");
		} else if (!scope.collapsibles.has(target)) {
			report(
				path,
				`There's no collapsible named "${target}" here for this toggle to open.`,
				"warning",
			);
		}
	}
}

/**
 * Every problem in `layout`: whole-template ones first, then in document order.
 * Without `systemLists` a suggestion list can't be called missing.
 */
export function findProblems(
	source: Layout,
	systemLists?: readonly SystemList[],
): Problem[] {
	// The Code tab can hold any JSON, `null` included.
	const layout: Layout = isRecord(source) ? source : {};
	const whole: Problem[] = [];
	const found: (Problem & { path: NodePath })[] = [];
	const seen = new Set<string>();
	const report: Report = (path, message, level = "error") => {
		const id = `${pathKey(path)} ${message}`;
		if (seen.has(id)) return;
		seen.add(id);
		found.push({ path, level, message });
	};

	const order = new Map<string, number>();
	checkNodes(layout[ROOT_SLOT], [ROOT_SLOT], report, order, systemLists);

	const walk: Walk = { layout, report, scopes: [], computed: [] };
	visit(walk, layout[ROOT_SLOT], [ROOT_SLOT], newScope(walk));

	const required = checkRequired(layout, report, whole);
	for (const scope of walk.scopes) checkScope(scope, report, required);

	const findCycle = cycleFinder(layout);
	for (const { path, formula } of walk.computed) {
		const chain = findCycle(path, formula);
		if (chain) {
			report(
				path,
				`This formula reads its own result (${chain.join(", ")}), so it can't be worked out.`,
				"warning",
			);
		}
	}

	const position = (path: NodePath) => order.get(pathKey(path)) ?? 0;
	found.sort((a, b) => position(a.path) - position(b.path));
	return [...whole, ...found];
}
