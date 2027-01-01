import type { SheetSize } from "./types";

/** The `size` of a whole number input that names none, from its `maxlength`. */
export function wholeNumberSize(maxlength: unknown): SheetSize {
	if (!Number.isInteger(maxlength) || (maxlength as number) < 1) return "sm";
	if ((maxlength as number) <= 2) return "xs";
	return (maxlength as number) <= 4 ? "sm" : "md";
}

/**
 * The number `value` stands for when it is a whole number: a safe integer, or
 * text holding one (optionally signed). Anything else is `undefined`.
 */
export function parseWholeNumber(value: unknown): number | undefined {
	const n =
		typeof value === "number"
			? value
			: typeof value === "string" && /^\s*[+-]?\d+\s*$/.test(value)
				? Number(value)
				: Number.NaN;
	if (!Number.isSafeInteger(n)) return undefined;
	// -0 would read back as 0 after a save anyway.
	return n === 0 ? 0 : n;
}

/** Whether `text` is a whole number, or the start of one (`""`, `"+"`, `"-"`). */
function isTypable(text: string, allowNegative: boolean): boolean {
	const pattern = allowNegative ? /^[+-]?\d*$/ : /^\+?\d*$/;
	return pattern.test(text) && (!/\d/.test(text) || parseWholeNumber(text) != null);
}

/**
 * Whether a whole number field takes the edit from `prev` to `next`. A value
 * saved before the field was a whole number one ("12 (+1)") can't match the
 * pattern, so there an edit only has to add nothing but digits.
 */
export function acceptsWholeNumberEdit(
	prev: string,
	next: string,
	allowNegative: boolean,
): boolean {
	if (isTypable(next, allowNegative)) return true;
	if (isTypable(prev, allowNegative)) return false;
	let start = 0;
	while (start < prev.length && prev[start] === next[start]) start++;
	let end = 0;
	const limit = Math.min(prev.length, next.length) - start;
	while (end < limit && prev[prev.length - 1 - end] === next[next.length - 1 - end]) {
		end++;
	}
	return /^\d*$/.test(next.slice(start, next.length - end));
}

/**
 * What to store for the typed `text`, or `undefined` to keep the stored value
 * because the number is only half typed.
 */
export function storedWholeNumber(text: string): number | string | undefined {
	const trimmed = text.trim();
	if (trimmed === "+" || trimmed === "-") return undefined;
	return parseWholeNumber(trimmed) ?? text;
}

/** An `input`'s authored `default`, in the type the field stores. */
export function inputDefault(
	value: string | number | undefined,
	valueType: "int" | "text" | undefined,
): string | number | undefined {
	if (value == null) return undefined;
	return (valueType === "int" ? parseWholeNumber(value) : undefined) ?? String(value);
}
