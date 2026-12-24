/** A game's rule for how a matching die shows in basic rolls; null means unset. */
export type DiceRule = {
	/** `d2` to `d1000`, or `d%` for d100. */
	die: string;
	/** `N`, `=N`, `>=N`, `>N`, `<=N`, `<N`, or `L-H` (inclusive), with no spaces. */
	face: string;
	/** Space-separated: `success`, `fail`, or `info`; `bold`, `underline`, `invert`. */
	style: string | null;
	reason: string | null;
	append_text: string | null;
	replace_text: string | null;
	hide_total: boolean;
};

/** A rule with its unset keys possibly left out, as presets write them. */
export type DiceRuleFields = Pick<DiceRule, "die" | "face"> &
	Partial<Omit<DiceRule, "die" | "face">>;

export const RULE_COLORS = ["success", "fail", "info"] as const;

export type RuleColor = (typeof RULE_COLORS)[number];

// These and the patterns below mirror the API's `DiceRule` schema.
export const MAX_DICE_RULES = 100;
const MAX_REASON_LENGTH = 100;
const MAX_TEXT_LENGTH = 40;
const DIE_PATTERN = /^d(%|[1-9]\d{0,3})$/;
const FACE_PATTERN = /^(?:(?:>=|<=|>|<|=)\s*)?\d{1,4}$|^(\d{1,4})\s*-\s*(\d{1,4})$/;

/** The die's number of sides, or null when it isn't a die a rule can name. */
export function dieSides(die: string): number | null {
	const match = DIE_PATTERN.exec(die.trim());
	if (!match) return null;
	const sides = match[1] === "%" ? 100 : Number(match[1]);
	return sides >= 2 && sides <= 1000 ? sides : null;
}

function faceError(face: string): string | null {
	const match = FACE_PATTERN.exec(face.trim());
	if (!match) return "Face must look like 20, >=5, <3, or 4-6.";
	if (match[1] && Number(match[1]) > Number(match[2]))
		return "A face range must go from low to high.";
	return null;
}

export function isValidFace(face: string): boolean {
	return faceError(face) === null;
}

/** The spaces the API drops; only meaningful for a face that passed validation. */
export function normalizeFace(face: string): string {
	return face.replace(/\s/g, "");
}

// Code points, as the API counts them, so an emoji is one character.
function isTooLong(text: string | null | undefined, max: number) {
	return [...(text?.trim() ?? "")].length > max;
}

export function diceRuleError(rule: DiceRuleFields): string | null {
	if (dieSides(rule.die) === null) return "Die must be d2 to d1000, or d%.";
	const face = faceError(rule.face);
	if (face) return face;
	if (isTooLong(rule.reason, MAX_REASON_LENGTH))
		return `Reason must be ${MAX_REASON_LENGTH} characters or fewer.`;
	if (isTooLong(rule.append_text, MAX_TEXT_LENGTH))
		return `Append text must be ${MAX_TEXT_LENGTH} characters or fewer.`;
	if (isTooLong(rule.replace_text, MAX_TEXT_LENGTH))
		return `Replace text must be ${MAX_TEXT_LENGTH} characters or fewer.`;
	const hasEffect = [rule.style, rule.append_text, rule.replace_text].some((value) =>
		value?.trim(),
	);
	if (!hasEffect && !rule.hide_total)
		return "Add a style, append text, replace text, or hide the total.";
	return null;
}

export type DieEffects = {
	color: RuleColor | null;
	bold: boolean;
	underline: boolean;
	invert: boolean;
	appendText: string | null;
	replaceText: string | null;
	hideTotal: boolean;
};

export function faceMatches(face: string, value: number): boolean {
	const range = /^(\d+)-(\d+)$/.exec(face);
	if (range) return value >= Number(range[1]) && value <= Number(range[2]);

	const comparison = /^(>=|<=|>|<|=)?(\d+)$/.exec(face);
	if (!comparison) return false;
	const [, operator, number] = comparison;
	const bound = Number(number);
	switch (operator) {
		case ">=":
			return value >= bound;
		case ">":
			return value > bound;
		case "<=":
			return value <= bound;
		case "<":
			return value < bound;
		default:
			return value === bound;
	}
}

/**
 * What the rules do to one die, or null when none match. Matching rules combine,
 * and the later one wins for color and text.
 */
export function dieEffects(
	rules: DiceRule[],
	sides: number,
	value: number,
	reason: string | null,
): DieEffects | null {
	const lowerReason = reason?.toLowerCase();
	const matches = rules.filter(
		(rule) =>
			(rule.die === "d%" ? 100 : Number(rule.die.slice(1))) === sides &&
			faceMatches(rule.face, value) &&
			(!rule.reason || lowerReason?.includes(rule.reason.toLowerCase())),
	);
	if (matches.length === 0) return null;

	const effects: DieEffects = {
		color: null,
		bold: false,
		underline: false,
		invert: false,
		appendText: null,
		replaceText: null,
		hideTotal: false,
	};
	for (const rule of matches) {
		const words = rule.style?.split(" ") ?? [];
		effects.color = RULE_COLORS.find((color) => words.includes(color)) ?? effects.color;
		effects.bold ||= words.includes("bold");
		effects.underline ||= words.includes("underline");
		effects.invert ||= words.includes("invert");
		effects.appendText = rule.append_text ?? effects.appendText;
		effects.replaceText = rule.replace_text ?? effects.replaceText;
		effects.hideTotal ||= rule.hide_total;
	}
	return effects;
}
