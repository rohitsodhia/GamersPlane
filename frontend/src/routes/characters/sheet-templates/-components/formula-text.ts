// The text form of a formula (`floor((score - 10) / 2)`), for the builder. The
// saved JSON is always the tree (`formula.ts`); this only reads and writes text.
// Refs are checked for form, not for whether they name a field (`refs.ts`).

import { type Expr, isOpName, OP_ARITY, type OpName } from "./formula";

export type ParseResult = { expr: Expr } | { error: string };

// Loosest first; all left-associative except the comparisons, which don't chain.
const BINARY_LEVELS: readonly (readonly OpName[])[] = [
	["||"],
	["&&"],
	["==", "!=", "<", "<=", ">", ">="],
	["+", "-"],
	["*", "/", "%"],
];
const COMPARISON_LEVEL = 2;
const UNARY_LEVEL = BINARY_LEVELS.length;
const ATOM_LEVEL = UNARY_LEVEL + 1;

const levelOf = (op: string) =>
	BINARY_LEVELS.findIndex((ops) => (ops as readonly string[]).includes(op));

const FUNCTION_NAMES: ReadonlySet<string> = new Set([
	"if",
	"floor",
	"ceil",
	"round",
	"abs",
	"min",
	"max",
	"clamp",
	"sum",
] satisfies OpName[]);

type Token =
	| { kind: "number"; text: string }
	| { kind: "ref"; text: string }
	| { kind: "symbol"; text: string }
	| { kind: "end"; text: "" };

class ParseError extends Error {}

const SPACE = /\s+/y;
const NUMBER = /\d+(\.\d+)?/y;
const SYMBOL = /\|\||&&|==|!=|<=|>=|[-+*/%<>=!(),]/y;
const NAME = /[A-Za-z][A-Za-z0-9_]*/y;
const KEY = /[A-Za-z0-9_]+/y;

function match(pattern: RegExp, text: string, at: number): string | undefined {
	pattern.lastIndex = at;
	return pattern.exec(text)?.[0];
}

/** Where the ref starting at `start` ends. */
function readRef(text: string, start: number): number {
	let i = start;
	let first = true;
	while (true) {
		if (text.startsWith("$(", i)) {
			i = readDynamic(text, i);
		} else if (first && text[i] === "$") {
			const name = match(NAME, text, i + 1) ?? "";
			if (name !== "row" && name !== "item" && name !== "index") {
				throw new ParseError(
					`\`$${name}\` isn't a known \`$\` ref. Use \`$row\`, \`$item\`, or \`$index\``,
				);
			}
			i += name.length + 1;
		} else {
			const segment = match(first ? NAME : KEY, text, i);
			if (segment === undefined) {
				throw new ParseError(
					`\`${text.slice(start, i + 1)}\` isn't a complete field name`,
				);
			}
			i += segment.length;
		}
		first = false;
		if (text[i] !== ".") break;
		i += 1;
	}
	if (text[i] === "$") {
		throw new ParseError("`$(...)` must be a whole part of the name");
	}
	return i;
}

/** Where the `$(inner)` segment starting at `start` ends. */
function readDynamic(text: string, start: number): number {
	const close = text.indexOf(")", start);
	if (close === -1) throw new ParseError("Close the `$(`");
	const inner = text.slice(start + 2, close);
	if (inner === "") throw new ParseError("Put a field inside `$()`");
	if (inner.includes("$(")) throw new ParseError("`$(...)` can't be nested");
	if (!/^[A-Za-z$]/.test(inner) || readRef(inner, 0) !== inner.length) {
		throw new ParseError(`Only a field name can go inside \`$(\`, not \`${inner}\``);
	}
	const end = close + 1;
	if (end < text.length && /[A-Za-z0-9_$]/.test(text[end])) {
		throw new ParseError("`$(...)` must be a whole part of the name");
	}
	return end;
}

function tokenize(text: string): Token[] {
	const tokens: Token[] = [];
	let i = 0;
	while (i < text.length) {
		const space = match(SPACE, text, i);
		if (space !== undefined) {
			i += space.length;
			continue;
		}
		const number = match(NUMBER, text, i);
		const symbol = match(SYMBOL, text, i);
		if (number !== undefined) {
			tokens.push({ kind: "number", text: number });
			i += number.length;
		} else if (symbol !== undefined) {
			tokens.push({ kind: "symbol", text: symbol });
			i += symbol.length;
		} else if (/[A-Za-z$]/.test(text[i])) {
			const end = readRef(text, i);
			tokens.push({ kind: "ref", text: text.slice(i, end) });
			i = end;
		} else if (text[i] === "&" || text[i] === "|") {
			throw new ParseError(`Use \`${text[i]}${text[i]}\`, not a single \`${text[i]}\``);
		} else {
			throw new ParseError(`\`${text[i]}\` can't be used in a formula`);
		}
	}
	return tokens;
}

function countMessage(name: string): string {
	const { min, max } = OP_ARITY[name as OpName];
	const values = min === 1 ? "value" : "values";
	return min === max
		? `\`${name}\` takes ${min} ${values}`
		: `\`${name}\` needs at least ${min} ${values}`;
}

function parseTokens(tokens: readonly Token[]): Expr {
	let position = 0;
	const peek = (): Token => tokens[position] ?? { kind: "end", text: "" };
	const next = (): Token => {
		const token = peek();
		position += 1;
		return token;
	};
	const isSymbol = (text: string) => peek().kind === "symbol" && peek().text === text;

	// A single `=` reads as `==`.
	function operatorAt(level: number): OpName | undefined {
		const token = peek();
		if (token.kind !== "symbol") return undefined;
		const op = token.text === "=" ? "==" : token.text;
		return (BINARY_LEVELS[level] as readonly string[]).includes(op)
			? (op as OpName)
			: undefined;
	}

	function binary(level: number): Expr {
		if (level === UNARY_LEVEL) return unary();
		let left = binary(level + 1);
		let op = operatorAt(level);
		while (op !== undefined) {
			next();
			left = { op, args: [left, binary(level + 1)] };
			op = operatorAt(level);
			if (level === COMPARISON_LEVEL && op !== undefined) {
				throw new ParseError(
					"Comparisons can't be chained. Join two with `&&`, such as `a < b && b < c`",
				);
			}
		}
		return left;
	}

	function unary(): Expr {
		if (isSymbol("!")) {
			next();
			return { op: "!", args: [unary()] };
		}
		if (isSymbol("-")) {
			next();
			// `-2` is a literal; `-(2)` and `-hp` negate.
			if (peek().kind === "number") {
				const value = number(next().text);
				return value === 0 ? 0 : -value;
			}
			return { op: "neg", args: [unary()] };
		}
		return atom();
	}

	function number(text: string): number {
		const value = Number(text);
		if (!Number.isFinite(value)) throw new ParseError("That number is too big");
		return value;
	}

	function atom(): Expr {
		const before = tokens[position - 1];
		const token = next();
		if (token.kind === "number") return number(token.text);
		if (token.kind === "ref") {
			if (token.text === "true") return true;
			if (token.text === "false") return false;
			if (!isSymbol("(")) return { ref: token.text };
			if (!FUNCTION_NAMES.has(token.text)) {
				throw new ParseError(`\`${token.text}\` isn't a function`);
			}
			next();
			return call(token.text as OpName);
		}
		if (token.text === "(") {
			const inner = binary(0);
			close();
			return inner;
		}
		if (before !== undefined) {
			throw new ParseError(`Add a value after \`${before.text}\``);
		}
		if (token.kind === "end") throw new ParseError("Enter a formula");
		throw new ParseError(`Add a value before \`${token.text}\``);
	}

	function call(name: OpName): Expr {
		const args: Expr[] = [];
		if (!isSymbol(")")) {
			args.push(binary(0));
			while (isSymbol(",")) {
				next();
				args.push(binary(0));
			}
		}
		close();
		const { min, max } = OP_ARITY[name];
		if (args.length < min || args.length > max) {
			throw new ParseError(countMessage(name));
		}
		return { op: name, args };
	}

	function close(): void {
		if (isSymbol(")")) {
			next();
			return;
		}
		if (peek().kind === "end") throw new ParseError("Close the `(`");
		unexpected();
	}

	function unexpected(): never {
		const token = peek();
		if (token.text === ")") throw new ParseError("Remove the extra `)`");
		if (token.text === ",") {
			throw new ParseError("A `,` only goes between the values of a function");
		}
		throw new ParseError(`Add an operator before \`${token.text}\``);
	}

	const expr = binary(0);
	if (peek().kind !== "end") unexpected();
	return expr;
}

export function parseFormula(text: string): ParseResult {
	try {
		return { expr: parseTokens(tokenize(text)) };
	} catch (err) {
		if (err instanceof ParseError) return { error: err.message };
		throw err;
	}
}

interface Printed {
	text: string;
	level: number;
}

const wrapBelow = ({ text, level }: Printed, min: number) =>
	level < min ? `(${text})` : text;

function print(expr: unknown): Printed | null {
	if (typeof expr === "boolean" || typeof expr === "number") {
		return { text: String(expr), level: ATOM_LEVEL };
	}
	if (typeof expr !== "object" || expr === null) return null;
	if ("ref" in expr) {
		return typeof expr.ref === "string" ? { text: expr.ref, level: ATOM_LEVEL } : null;
	}
	if (!("op" in expr) || !("args" in expr)) return null;
	const { op, args } = expr;
	if (!isOpName(op) || !Array.isArray(args)) return null;
	const { min, max } = OP_ARITY[op];
	if (args.length < min || args.length > max) return null;

	const printed: Printed[] = [];
	for (const arg of args) {
		const part = print(arg);
		if (part === null) return null;
		printed.push(part);
	}

	if (FUNCTION_NAMES.has(op)) {
		return {
			text: `${op}(${printed.map((part) => part.text).join(", ")})`,
			level: ATOM_LEVEL,
		};
	}
	if (op === "!") {
		return { text: `!${wrapBelow(printed[0], UNARY_LEVEL)}`, level: UNARY_LEVEL };
	}
	if (op === "neg") {
		// `-2` would read back as a literal.
		const operand =
			typeof args[0] === "number" && args[0] >= 0
				? `(${printed[0].text})`
				: wrapBelow(printed[0], UNARY_LEVEL);
		return { text: `-${operand}`, level: UNARY_LEVEL };
	}
	const level = levelOf(op);
	const leftMin = level === COMPARISON_LEVEL ? level + 1 : level;
	const left = wrapBelow(printed[0], leftMin);
	const right = wrapBelow(printed[1], level + 1);
	return { text: `${left} ${op} ${right}`, level };
}

function sameTree(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
	const keys = Object.keys(a);
	return (
		keys.length === Object.keys(b).length &&
		keys.every(
			(key) =>
				Object.hasOwn(b, key) &&
				sameTree(
					(a as Record<string, unknown>)[key],
					(b as Record<string, unknown>)[key],
				),
		)
	);
}

/**
 * `expr` as text, with only the parentheses needed, or `null` when parsing that
 * text wouldn't give back the same tree (a malformed tree, a hyphenated name).
 */
export function printFormula(expr: Expr): string | null {
	const printed = print(expr);
	if (printed === null) return null;
	const parsed = parseFormula(printed.text);
	return "expr" in parsed && sameTree(parsed.expr, expr) ? printed.text : null;
}
