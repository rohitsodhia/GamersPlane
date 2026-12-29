// Pure evaluator for character-sheet computed-field formulas.
//
// A formula is a small expression TREE (AST) authored directly as JSON.
//
//   Expr :=
//     | number                        literal, e.g. 10
//     | boolean                       literal
//     | { ref: string }               read another field's value by ref path
//                                     (the caller resolves it; see `refs.ts`)
//     | { op: OpName, args: Expr[] }   apply a whitelisted operator / function
//
// `op` is a FIXED whitelist: no property access, no function lookup by string,
// no `eval`. Same threat model as the "no author-supplied CSS" decision — the
// sheet JSON is untrusted.
//
// A `ref` starting with `$` is relative to render context (see `refs.ts` and
// `createRefResolver` in `loop-context.tsx`). `$row.x` still reads the value
// store (from the current row), but `$index` (the nearest `loop`'s 0-based
// iteration) and `$item.x` (its current `items` entry) are "magic": they never
// touch the store. The evaluator does not special-case any of these —
// resolution is entirely the caller's resolver's job.

export type Expr = number | boolean | RefExpr | OpExpr;

export interface RefExpr {
	/** A ref path (`stats.str.mod`, `$row.score`, `$index`, …), resolved by the caller. */
	ref: string;
}

export interface OpExpr {
	op: OpName;
	args: Expr[];
}

const exactly = (n: number) => ({ min: n, max: n });
const atLeast = (n: number) => ({ min: n, max: Number.POSITIVE_INFINITY });

/**
 * Every op and how many args it takes. Doubles as the validation whitelist;
 * `_OP_ARITY` in the API's `layout_refs.py` mirrors it.
 */
export const OP_ARITY = {
	"+": exactly(2),
	"-": exactly(2),
	"*": exactly(2),
	"/": exactly(2),
	"%": exactly(2),
	neg: exactly(1),
	"==": exactly(2),
	"!=": exactly(2),
	"<": exactly(2),
	"<=": exactly(2),
	">": exactly(2),
	">=": exactly(2),
	"&&": exactly(2),
	"||": exactly(2),
	"!": exactly(1),
	if: exactly(3),
	floor: exactly(1),
	ceil: exactly(1),
	round: exactly(1),
	abs: exactly(1),
	min: atLeast(1),
	max: atLeast(1),
	clamp: exactly(3),
	sum: atLeast(0),
};

export type OpName = keyof typeof OP_ARITY;

export const isOpName = (op: unknown): op is OpName =>
	typeof op === "string" && Object.hasOwn(OP_ARITY, op);

export function formatSigned(n: number): string {
	return n >= 0 ? `+${n}` : String(n);
}

/** The evaluator never sees the store; the caller resolves refs. */
export type RefResolver = (name: string) => unknown;

export type FormulaValue = number | boolean;

export class FormulaError extends Error {
	override name = "FormulaError";
}

/**
 * Evaluate `expr`, resolving `{ ref }` nodes through `resolve`.
 *
 * Coercion is deliberately lenient (this drives a character sheet, not a
 * compiler): a ref that is missing, empty, or non-numeric resolves to `0`;
 * booleans act as `0` / `1` in arithmetic and as themselves in conditionals;
 * division / modulo by zero yields `0`.
 *
 * Throws `FormulaError` only for a malformed tree: an unknown `op`, a node that
 * is neither literal / ref / op, or an op given the wrong number of args.
 */
export function evaluate(expr: Expr, resolve: RefResolver): FormulaValue {
	if (typeof expr === "number" || typeof expr === "boolean") return expr;

	if (expr !== null && typeof expr === "object" && "ref" in expr) {
		return toNumber(resolve(expr.ref));
	}

	if (
		expr === null ||
		typeof expr !== "object" ||
		!("op" in expr) ||
		!Array.isArray(expr.args)
	) {
		throw new FormulaError(`not a formula node: ${JSON.stringify(expr)}`);
	}

	const { op, args } = expr;
	const ev = (e: Expr) => evaluate(e, resolve);
	expectArity(args, op);

	// Short-circuiting / branching ops evaluate their args lazily.
	switch (op) {
		case "&&":
			return truthy(ev(args[0])) ? truthy(ev(args[1])) : false;
		case "||":
			return truthy(ev(args[0])) ? true : truthy(ev(args[1]));
		case "!":
			return !truthy(ev(args[0]));
		case "if":
			return truthy(ev(args[0])) ? ev(args[1]) : ev(args[2]);
		case "neg":
			return -num(ev(args[0]));
	}

	if (op in NUMERIC_BINARY) {
		return NUMERIC_BINARY[op](num(ev(args[0])), num(ev(args[1])));
	}
	if (op in COMPARISON) {
		return COMPARISON[op](num(ev(args[0])), num(ev(args[1])));
	}

	const vals = args.map((a) => num(ev(a)));
	switch (op) {
		case "floor":
			return Math.floor(vals[0]);
		case "ceil":
			return Math.ceil(vals[0]);
		case "round":
			return Math.round(vals[0]);
		case "abs":
			return Math.abs(vals[0]);
		case "min":
			return Math.min(...vals);
		case "max":
			return Math.max(...vals);
		case "sum":
			return vals.reduce((a, b) => a + b, 0);
		case "clamp": {
			const [v, lo, hi] = vals;
			return Math.min(Math.max(v, lo), hi);
		}
		default:
			throw new FormulaError(`unknown formula op: ${JSON.stringify(op)}`);
	}
}

/**
 * `evaluate`, or `fallback` if it throws. A `FormulaError` is DEV-warned, led by
 * `context`.
 */
export function evaluateOr<T>(
	expr: Expr,
	resolve: RefResolver,
	fallback: T,
	context: string,
): FormulaValue | T {
	try {
		return evaluate(expr, resolve);
	} catch (err) {
		if (import.meta.env.DEV && err instanceof FormulaError) {
			console.warn(`[sheet] ${context}: ${err.message}`);
		}
		return fallback;
	}
}

const NUMERIC_BINARY: Record<string, (a: number, b: number) => number> = {
	"+": (a, b) => a + b,
	"-": (a, b) => a - b,
	"*": (a, b) => a * b,
	"/": (a, b) => (b === 0 ? 0 : a / b),
	"%": (a, b) => (b === 0 ? 0 : a % b),
};

const COMPARISON: Record<string, (a: number, b: number) => boolean> = {
	"==": (a, b) => a === b,
	"!=": (a, b) => a !== b,
	"<": (a, b) => a < b,
	"<=": (a, b) => a <= b,
	">": (a, b) => a > b,
	">=": (a, b) => a >= b,
};

/** Store value (unknown, usually a string from an <input>) -> number. */
function toNumber(raw: unknown): number {
	if (raw === null || raw === undefined || raw === "") return 0;
	if (typeof raw === "boolean") return raw ? 1 : 0;
	const n = Number(raw);
	return Number.isNaN(n) ? 0 : n;
}

function num(v: FormulaValue): number {
	return typeof v === "boolean" ? (v ? 1 : 0) : v;
}

function truthy(v: FormulaValue): boolean {
	return typeof v === "boolean" ? v : v !== 0 && !Number.isNaN(v);
}

function expectArity(args: Expr[], op: string): void {
	if (!isOpName(op)) {
		throw new FormulaError(`unknown formula op: ${JSON.stringify(op)}`);
	}
	const { min, max } = OP_ARITY[op];
	if (args.length < min || args.length > max) {
		const wanted = min === max ? `${min}` : `at least ${min}`;
		throw new FormulaError(
			`formula op "${op}" expects ${wanted} argument(s), got ${args.length}`,
		);
	}
}
