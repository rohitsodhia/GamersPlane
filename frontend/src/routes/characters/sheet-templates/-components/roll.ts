// The ref resolver is injected, like `resolveClickValue` in `Button.tsx`, so
// these stay unit-testable.

import type { RefResolver } from "./formula";
import type { RollSpec, SheetElement } from "./types";

/** A group's default roll reason: the text of its first `label` / `text` child. */
export function groupRollReason(content: SheetElement[]): string {
	for (const child of content) {
		if (
			(child?.type === "label" || child?.type === "text") &&
			typeof child.text === "string" &&
			child.text
		) {
			return child.text;
		}
	}
	return "";
}

export interface RollRequest {
	dice: string;
	reason: string;
	mode: "new" | "add";
}

export interface BuiltRoll extends RollRequest {
	/** The spec asked for advantage: `dice` is the normal form (`applyAdvantage` rewrites it). */
	advantage: boolean;
}

export type BuildRollResult = BuiltRoll | { error: string };

export type AdvantageChoice = "advantage" | "normal" | "disadvantage";

/** Matches the API's `NewRollInput.reason` limit. */
export const MAX_REASON_LENGTH = 100;

// Mirrors `api/src/app/tools/dice/basic.py` (TERM_RE, MAX_DICE, MAX_SIDES).
const MAX_DICE = 100;
const MIN_SIDES = 2;
const MAX_SIDES = 1000;
const COMPARATOR = "(?:<=|>=|<|>|=)";
// The lookahead leaves the `d` for `dl`, `dh`, or `dis`.
const SORT = "sd(?![hl]|is)|s";
// Stands for a number a template can't know yet (a `${ref}`). Only a lenient
// check accepts it, and `Number()` turns it into NaN.
const UNKNOWN = "?";

function grammar(num: string) {
	return {
		term: new RegExp(
			`([+-]?)(?:((?:${num})?)d(${num}|%)((?:adv|dis|!!?|ro?${COMPARATOR}?${num}|[kd][hl]${num}|${COMPARATOR}${num}|${SORT})*)|(${num}))`,
			"iy",
		),
		suffix: new RegExp(
			`(adv|dis)|(!!?)|(ro?)(${COMPARATOR}?${num})|([kd][hl])(${num})|(${COMPARATOR}${num})|(${SORT})`,
			"gi",
		),
		number: new RegExp(`^(?:${num})$`),
	};
}

type Grammar = ReturnType<typeof grammar>;

const STRICT = grammar("\\d+");
const LENIENT = grammar("(?:\\d+|\\?)");
// The lookbehind keeps the `vs` in `advs` from reading as a target.
const TARGET_SEPARATOR = "(?<!ad)vs";

type SuffixKind = "advantage" | "explode" | "reroll" | "keep" | "success" | "sort";

/** Why a term's suffix tokens are invalid, or null. Each kind may appear once. */
function suffixError(
	suffix: string,
	count: number,
	sides: number,
	syntax: Grammar,
): string | null {
	const seen = new Set<SuffixKind>();
	let advantage = false;
	let keep: { kind: string; n: number } | null = null;
	let reroll: { op: string; value: number } | null = null;
	for (const token of suffix.matchAll(syntax.suffix)) {
		const kind: SuffixKind =
			token[1] != null
				? "advantage"
				: token[2] != null
					? "explode"
					: token[3] != null
						? "reroll"
						: token[5] != null
							? "keep"
							: token[7] != null
								? "success"
								: "sort";
		if (seen.has(kind)) {
			return `has more than one ${kind === "keep" ? "keep/drop" : kind} option in "${suffix}"`;
		}
		seen.add(kind);
		if (kind === "advantage") advantage = true;
		else if (kind === "keep") {
			keep = { kind: (token[5] ?? "").toLowerCase(), n: Number(token[6]) };
		} else if (kind === "reroll") {
			const cond = /^(<=|>=|<|>|=)?(\d+)$/.exec(token[4] ?? "");
			reroll = { op: cond?.[1] ?? "=", value: Number(cond?.[2]) };
		}
	}
	// NaN marks an unknown number: checks that need its value are skipped.
	if (advantage) {
		if (
			(!Number.isNaN(count) && count !== 1) ||
			(!Number.isNaN(sides) && sides !== 20)
		) {
			return "advantage and disadvantage need a single d20";
		}
		if (keep != null) {
			return "advantage and disadvantage can't be combined with keep/drop";
		}
		if (seen.has("sort")) return "advantage and disadvantage can't be sorted";
	} else if (keep != null && !Number.isNaN(count)) {
		if (keep.kind.startsWith("k") && (keep.n < 1 || keep.n > count)) {
			return `keeps ${keep.n} of ${count} dice; keep 1 to ${count}`;
		}
		if (keep.kind.startsWith("d") && (keep.n < 1 || keep.n >= count)) {
			return `drops ${keep.n} of ${count} dice; drop 1 to ${count - 1}`;
		}
	}
	if (reroll != null && !Number.isNaN(sides)) {
		const { op, value } = reroll;
		let all = true;
		for (let face = 1; face <= sides && all; face++) {
			all = compare(face, op, value);
		}
		if (all) return "has a reroll condition that matches every face";
	}
	return null;
}

function compare(a: number, op: string, b: number): boolean {
	switch (op) {
		case "<":
			return a < b;
		case "<=":
			return a <= b;
		case ">":
			return a > b;
		case ">=":
			return a >= b;
		default:
			return a === b;
	}
}

/**
 * Why `dice` isn't a string the roller will accept, or null when it is. Same
 * grammar as the basic roller: comma-separated groups of `NdS` / `dS` / `d%`
 * terms (optional `adv`/`dis`, `!`/`!!`, `r`/`ro` reroll, `kh`/`kl`/`dh`/`dl` keep or
 * drop, a success target such as `>=8`, and `s`/`sd` sorting) and integer
 * modifiers, signs between terms, spaces ignored, 1..100 dice in total of 2..1000 sides, keep count 1..N,
 * and an optional `vs N` total target ending a group.
 */
export function diceError(
	dice: string,
	{
		lenient = false,
		shown = dice,
	}: {
		/** Lets `?` stand for an unknown number, as `lenient` does in `basic.py`. */
		lenient?: boolean;
		/** The text the message quotes, when `dice` is a rewritten form of it. */
		shown?: string;
	} = {},
): string | null {
	const syntax = lenient ? LENIENT : STRICT;
	const groups = dice.replaceAll(" ", "").split(",");
	let sawRoll = false;
	let totalDice = 0;
	for (const group of groups) {
		if (group === "") continue;
		const [terms = "", target, ...extraTargets] = group.split(
			new RegExp(TARGET_SEPARATOR, "i"),
		);
		if (extraTargets.length > 0) {
			return `"${shown}" has more than one vs target in a group`;
		}
		if (target === "") return `"${shown}" is missing the target number after vs`;
		if (target != null && !syntax.number.test(target)) {
			return `"${shown}" needs a single whole number after vs, not "${target}"`;
		}
		let pos = 0;
		let groupDice = 0;
		let modifier = 0;
		while (pos < terms.length) {
			syntax.term.lastIndex = pos;
			const match = syntax.term.exec(terms);
			if (match == null) return `"${shown}" isn't a valid dice expression`;
			pos = syntax.term.lastIndex;
			if (match[3] == null) {
				modifier += (match[1] === "-" ? -1 : 1) * Number(match[5]);
			} else {
				groupDice++;
				const count = match[2] ? Number(match[2]) : 1;
				const sides = match[3] === "%" ? 100 : Number(match[3]);
				if (count < 1 || count > MAX_DICE) {
					return `"${shown}" rolls ${count} dice; use 1 to ${MAX_DICE}`;
				}
				if (sides < MIN_SIDES || sides > MAX_SIDES) {
					return `"${shown}" has a d${sides}; dice need ${MIN_SIDES} to ${MAX_SIDES} sides`;
				}
				const suffix = match[4] ?? "";
				const problem = suffixError(suffix, count, sides, syntax);
				if (problem != null) return `"${shown}" ${problem}`;
				totalDice += /adv|dis/i.test(suffix) ? 2 : Number.isNaN(count) ? 1 : count;
			}
		}
		// A group with no dice and a zero modifier is skipped, as the API does.
		// An unknown (NaN) modifier counts as something to roll.
		if (groupDice > 0 || modifier !== 0) sawRoll = true;
		else if (target != null) {
			return `"${shown}" has nothing to roll before the vs target`;
		}
	}
	if (totalDice > MAX_DICE) {
		return `"${shown}" rolls ${totalDice} dice in total; the limit is ${MAX_DICE}`;
	}
	return sawRoll ? null : "Nothing to roll";
}

// A single-die d20 term: `d20` or `1d20`, on its own or before a `vs` target (not
// 11d20, and not one that already carries a suffix such as `d20adv`, `d20kh1`,
// or `d20!`).
const SINGLE_D20_RE = /(?<=^|[+,-])1?d20(?=$|[+,-]| ?vs)/i;

export function applyAdvantage(dice: string, choice: AdvantageChoice): string {
	if (choice === "normal") return dice;
	return dice.replace(SINGLE_D20_RE, choice === "advantage" ? "d20adv" : "d20dis");
}

export type TemplatePart = { text: string } | { ref: string };

/**
 * Splits a `${ref}` template into literal text and ref paths. A ref runs to the
 * `}` that closes its `${`, skipping any `(…)` / `{…}` nested inside it (a
 * dynamic `$(…)` segment). Only a ref path goes inside: no formulas. Throws
 * `TemplateError` for an unterminated or empty `${}`. (The API mirrors this in
 * `roll_template.py`.)
 */
export function parseTemplate(template: string): TemplatePart[] {
	const parts: TemplatePart[] = [];
	let pos = 0;
	while (pos < template.length) {
		const open = template.indexOf("${", pos);
		if (open === -1) break;
		if (open > pos) parts.push({ text: template.slice(pos, open) });
		let depth = 0;
		let end = -1;
		for (let i = open + 2; i < template.length; i++) {
			const ch = template[i];
			if (ch === "(" || ch === "{") depth++;
			else if (ch === ")") depth--;
			else if (ch === "}") {
				if (depth === 0) {
					end = i;
					break;
				}
				depth--;
			}
		}
		if (end === -1) throw new TemplateError(`unterminated "\${" in "${template}"`);
		const ref = template.slice(open + 2, end).trim();
		if (ref === "") throw new TemplateError(`empty "\${}" in "${template}"`);
		parts.push({ ref });
		pos = end + 1;
	}
	if (pos < template.length) parts.push({ text: template.slice(pos) });
	return parts;
}

export class TemplateError extends Error {
	override name = "TemplateError";
}

/**
 * The integer a `${ref}` in `dice` stands for: numbers truncate, booleans are
 * 0 / 1, a missing or empty value is 0, numeric text (inputs store strings)
 * parses. Anything else is a `TemplateError`.
 */
function diceNumber(ref: string, value: unknown): number {
	if (value == null || value === "") return 0;
	if (typeof value === "boolean") return Number(value);
	const n =
		typeof value === "number"
			? value
			: typeof value === "string" && value.trim() !== ""
				? Number(value)
				: Number.NaN;
	if (!Number.isFinite(n)) {
		const shown = typeof value === "string" ? `'${value}'` : "not a value";
		throw new TemplateError(`\${${ref}} is ${shown}, not a number`);
	}
	return Math.trunc(n);
}

/**
 * Tidies a substituted dice string: strips spaces (except around `vs`, so the
 * composer stays readable), collapses runs of signs (`+-` / `-+` to `-`, `--` /
 * `++` to `+`), drops a bare `+0` / `-0` modifier term (never `+0d6`, or the 0
 * in `10`), and drops a `+` leading a group. Mirrored by the API's static shape
 * check.
 */
export function normalizeDice(dice: string): string {
	return dice
		.replaceAll(" ", "")
		.replace(/[+-]{2,}/g, (run) => ((run.match(/-/g) ?? []).length % 2 ? "-" : "+"))
		.replace(/[+-]0(?![0-9d])/gi, "")
		.replace(/(^|,)\+/g, "$1")
		.replace(new RegExp(TARGET_SEPARATOR, "gi"), " vs ")
		.trim();
}

// Literal text a dice template may hold outside `${}`: `_DICE_TEXT_RE` in
// `layout_validation.py`.
const DICE_TEXT_RE = /^[0-9dDaAvVsSiIrRoOkKhHlL%!<>=+, -]*$/;

/**
 * Why a `roll.dice` template can't be saved, or null. Mirrors
 * `_validate_dice_template` in `layout_validation.py`, which also runs on draft
 * saves: refs are unknown numbers, so rules that need their values wait for
 * roll time.
 */
export function rollTemplateError(dice: string, advantage: boolean): string | null {
	let parts: TemplatePart[];
	try {
		parts = parseTemplate(dice);
	} catch (err) {
		if (err instanceof TemplateError) return err.message;
		throw err;
	}
	if (parts.some((part) => "text" in part && !DICE_TEXT_RE.test(part.text))) {
		return `"${dice}" may only contain digits, spaces, and dice syntax outside \${…}`;
	}
	const filled = (standIn: string) =>
		normalizeDice(parts.map((part) => ("text" in part ? part.text : standIn)).join(""));
	const invalid = diceError(filled(UNKNOWN), { lenient: true, shown: dice });
	if (invalid != null) return invalid;
	if (advantage && !SINGLE_D20_RE.test(filled("2"))) {
		return noSingleD20(dice);
	}
	return null;
}

const noSingleD20 = (dice: string) => `"${dice}" has no single d20 for advantage`;

function refText(value: unknown): string {
	return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function capReason(reason: string): string {
	return reason.trim().slice(0, MAX_REASON_LENGTH);
}

/**
 * Never throws on bad input: it returns `{ error }` so the caller can show it
 * instead of silently doing nothing.
 */
export function buildRoll(
	spec: RollSpec,
	resolve: RefResolver,
	fallbackReason: string,
): BuildRollResult {
	let dice: string;
	let reason: string;
	try {
		dice = normalizeDice(
			parseTemplate(spec.dice)
				.map((part) =>
					"text" in part ? part.text : String(diceNumber(part.ref, resolve(part.ref))),
				)
				.join(""),
		);
		reason = capReason(
			spec.reason == null
				? fallbackReason
				: parseTemplate(spec.reason)
						.map((part) => ("text" in part ? part.text : refText(resolve(part.ref))))
						.join(""),
		);
	} catch (err) {
		if (err instanceof TemplateError) return { error: err.message };
		throw err;
	}

	const invalid = diceError(dice);
	if (invalid != null) return { error: invalid };

	const advantage = spec.advantage === true;
	if (advantage && !SINGLE_D20_RE.test(dice)) {
		return { error: noSingleD20(dice) };
	}

	return { dice, reason, mode: spec.mode ?? "new", advantage };
}

// Elements a click should be left to: forwarding it to the roll would fight
// whatever the user meant to press. `label` is deliberately absent: rolls only
// exist in display mode, where no control is there for a label to activate, and
// a label is usually the title of the row being rolled.
const INTERACTIVE =
	'button, a[href], input, select, textarea, summary, [role="button"], [role="switch"], [role="checkbox"], [role="combobox"], [role="listbox"], [role="menuitem"], [contenteditable]:not([contenteditable="false"])';

/**
 * True when a click on `target` landed on an interactive descendant of
 * `boundary` (so the element-wide roll click must not also fire). The boundary
 * itself and anything outside it never count.
 */
export function isInteractiveTarget(
	target: EventTarget | null,
	boundary: Element,
): boolean {
	if (!(target instanceof Element)) return false;
	const hit = target.closest(INTERACTIVE);
	return hit != null && hit !== boundary && boundary.contains(hit);
}
