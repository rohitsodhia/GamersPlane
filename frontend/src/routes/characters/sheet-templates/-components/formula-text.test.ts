import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Expr } from "./formula";
import { parseFormula, printFormula } from "./formula-text";

const ref = (name: string): Expr => ({ ref: name });
const op = (name: string, ...args: Expr[]) => ({ op: name, args }) as Expr;
const [a, b, c] = [ref("a"), ref("b"), ref("c")];

describe("parseFormula and printFormula", () => {
	it.each<[string, Expr]>([
		["1.5", 1.5],
		["-2", -2],
		["true", true],
		["a + b * c", op("+", a, op("*", b, c))],
		["(a + b) * c", op("*", op("+", a, b), c)],
		["a + b + c", op("+", op("+", a, b), c)],
		["a - (b - c)", op("-", a, op("-", b, c))],
		["a % b / c", op("/", op("%", a, b), c)],
		["a || b && c", op("||", a, op("&&", b, c))],
		["a == b + c", op("==", a, op("+", b, c))],
		["(a < b) != false", op("!=", op("<", a, b), false)],
		["a >= (b <= c)", op(">=", a, op("<=", b, c))],
		["!(a && b)", op("!", op("&&", a, b))],
		["!a > b", op(">", op("!", a), b)],
		["a - -2", op("-", a, -2)],
		["-a * b", op("*", op("neg", a), b)],
		["-(a + b)", op("neg", op("+", a, b))],
		["-(2)", op("neg", 2)],
		["--2", op("neg", -2)],
		["--a", op("neg", op("neg", a))],
		["sum()", op("sum")],
		["sum(a, b, c)", op("sum", a, b, c)],
		["max(a)", op("max", a)],
		["clamp(a, 0, 5)", op("clamp", a, 0, 5)],
		["if(a > 0, b, -1)", op("if", op(">", a, 0), b, -1)],
		["floor((score - 10) / 2)", op("floor", op("/", op("-", ref("score"), 10), 2))],
		["floor + min(max, 1)", op("+", ref("floor"), op("min", ref("max"), 1))],
	])("read and write %s", (text, expr) => {
		expect(parseFormula(text)).toEqual({ expr });
		expect(printFormula(expr)).toBe(text);
	});

	it.each([
		"hp",
		"stats.str.mod",
		"levels.1.slots",
		"$row.score",
		"$item.sides",
		"$index",
		"stats.$($row.stat).mod",
		"$(note).anything",
		"$row.$($row.which)",
	])("keeps the ref %s whole", (name) => {
		expect(parseFormula(name)).toEqual({ expr: ref(name) });
		expect(printFormula(ref(name))).toBe(name);
	});
});

describe("parseFormula", () => {
	it.each<[string, Expr]>([
		["a = 1", op("==", a, 1)],
		["  floor ( a )  ", op("floor", a)],
		["a-1", op("-", a, 1)],
		["-0", 0],
	])("reads %s", (text, expr) => {
		expect(parseFormula(text)).toEqual({ expr });
	});

	it.each([
		["", "Enter a formula"],
		["2d6", "Add an operator before `d6`"],
		["a (b)", "`a` isn't a function"],
		["(a b)", "Add an operator before `b`"],
		["a +", "Add a value after `+`"],
		["* a", "Add a value before `*`"],
		["()", "Add a value after `(`"],
		["(a + b", "Close the `(`"],
		["a)", "Remove the extra `)`"],
		["a, b", "A `,` only goes between the values of a function"],
		["floor(a, b)", "`floor` takes 1 value"],
		["if(a, b)", "`if` takes 3 values"],
		["min()", "`min` needs at least 1 value"],
		[
			"1 < a < 5",
			"Comparisons can't be chained. Join two with `&&`, such as `a < b && b < c`",
		],
		["a & b", "Use `&&`, not a single `&`"],
		["a ^ 2", "`^` can't be used in a formula"],
		["stats..score", "`stats..` isn't a complete field name"],
		["$foo.a", "`$foo` isn't a known `$` ref. Use `$row`, `$item`, or `$index`"],
		["stats.$($row.stat.mod", "Close the `$(`"],
		["stats.$().mod", "Put a field inside `$()`"],
		["stats.$($(a)).mod", "`$(...)` can't be nested"],
		["stats.$(a + b).mod", "Only a field name can go inside `$(`, not `a + b`"],
		["stats.x$(a)", "`$(...)` must be a whole part of the name"],
		["stats.$(a)x", "`$(...)` must be a whole part of the name"],
		["9".repeat(400), "That number is too big"],
	])("explains what's wrong with %j", (text, error) => {
		expect(parseFormula(text)).toEqual({ error });
	});
});

describe("printFormula", () => {
	it.each<[string, unknown]>([
		["too few args", op("+", a)],
		["an unknown op", op("pow", a, 2)],
		["args that aren't a list", { op: "floor", args: a }],
		["a string node", "hp"],
		["a null arg", op("floor", null as unknown as Expr)],
		["a ref that isn't a string", { ref: 3 }],
		["an extra key", { op: "floor", args: [a], note: "x" }],
		["a hyphenated name", ref("max-hp")],
		["a name that reads as a boolean", ref("true")],
		["a ref with a space", ref("hit points")],
		["a number with an exponent", 1e21],
	])("gives null for %s", (_, expr) => {
		expect(printFormula(expr as Expr)).toBeNull();
	});
});

/** Every formula in a layout, wherever one can be written. */
function formulasIn(node: unknown): Expr[] {
	if (typeof node !== "object" || node === null) return [];
	if (Array.isArray(node)) return node.flatMap(formulasIn);
	return Object.entries(node).flatMap(([key, value]) => {
		if (key === "formula" || key === "when" || key === "to") return [value];
		if (key === "count" && typeof value === "object") return [value];
		if (key === "class_when") return Object.values(value as object);
		return formulasIn(value);
	});
}

describe("seed formulas", () => {
	it.each(["sheet_templates/dnd5.json", "test_sheet_layout.json"])(
		"in %s survive print then parse",
		(file) => {
			const layout = JSON.parse(
				readFileSync(resolve(process.cwd(), "..", "cli", "data", file), "utf8"),
			);
			const formulas = formulasIn(layout);
			expect(formulas.length).toBeGreaterThan(0);

			for (const expr of formulas) {
				const text = printFormula(expr);
				expect(text, JSON.stringify(expr)).not.toBeNull();
				expect(parseFormula(text ?? "")).toEqual({ expr });
			}
		},
	);
});
