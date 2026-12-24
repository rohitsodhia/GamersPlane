import {
	type DiceRule,
	type DiceRuleFields,
	diceRuleError,
	MAX_DICE_RULES,
	normalizeFace,
	RULE_COLORS,
	type RuleColor,
} from "#/components/dice/dice-rules";

/** A rule as the game form edits it. */
export type DiceRuleDraft = {
	key: string;
	die: string;
	face: string;
	color: RuleColor | "";
	bold: boolean;
	underline: boolean;
	invert: boolean;
	reason: string;
	appendText: string;
	replaceText: string;
	hideTotal: boolean;
};

export type DiceRulePreset = { name: string; rules: DiceRuleFields[] };

export function toDraft(rule: DiceRuleFields, key: string): DiceRuleDraft {
	const words = rule.style?.split(" ") ?? [];
	return {
		key,
		die: rule.die,
		face: rule.face,
		color: RULE_COLORS.find((color) => words.includes(color)) ?? "",
		bold: words.includes("bold"),
		underline: words.includes("underline"),
		invert: words.includes("invert"),
		reason: rule.reason ?? "",
		appendText: rule.append_text ?? "",
		replaceText: rule.replace_text ?? "",
		hideTotal: rule.hide_total ?? false,
	};
}

let newRows = 0;

// Not `crypto.randomUUID`, which needs a secure context.
function newKey() {
	newRows += 1;
	return `new-${newRows}`;
}

export function emptyDraft(): DiceRuleDraft {
	return toDraft({ die: "", face: "" }, newKey());
}

export function draftToRule(draft: DiceRuleDraft): DiceRule {
	const style = [
		draft.color,
		draft.bold && "bold",
		draft.underline && "underline",
		draft.invert && "invert",
	]
		.filter(Boolean)
		.join(" ");
	return {
		die: draft.die.trim(),
		face: draft.face.trim(),
		style: style || null,
		reason: draft.reason.trim() || null,
		append_text: draft.appendText.trim() || null,
		replace_text: draft.replaceText.trim() || null,
		hide_total: draft.hideTotal,
	};
}

/** What's sent to the API, for drafts that have passed validation. */
export function draftsToRules(drafts: DiceRuleDraft[]): DiceRule[] {
	return drafts.map((draft) => {
		const rule = draftToRule(draft);
		return { ...rule, face: normalizeFace(rule.face) };
	});
}

export function draftError(draft: DiceRuleDraft): string | null {
	return diceRuleError(draftToRule(draft));
}

/** Why the game can't be saved with these rules, or undefined when it can. */
export function draftsError(drafts: DiceRuleDraft[]): string | undefined {
	const invalid = drafts.flatMap((draft, index) =>
		draftError(draft) ? [index + 1] : [],
	);
	if (invalid.length === 0) return undefined;
	const rules =
		invalid.length === 1 ? `dice rule ${invalid[0]}` : `${invalid.length} dice rules`;
	return `Fix ${rules} before saving.`;
}

/** The drafts with the preset's rules copied on, or null if that's too many. */
export function addPreset(
	drafts: DiceRuleDraft[],
	preset: DiceRulePreset,
): DiceRuleDraft[] | null {
	if (drafts.length + preset.rules.length > MAX_DICE_RULES) return null;
	return [...drafts, ...preset.rules.map((rule) => toDraft(rule, newKey()))];
}

/** A number the face matches, for showing what the rule looks like. */
export function sampleValue(face: string): number {
	const [, operator, digits] = /^(>=|<=|>|<|=)?(\d+)/.exec(normalizeFace(face)) ?? [];
	const number = Number(digits);
	if (operator === ">") return number + 1;
	if (operator === "<") return number - 1;
	return number;
}
