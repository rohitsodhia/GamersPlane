import type { PbtaRollMode, PbtaRollOptions } from "#/queries/dice";

// The modifier stays a string while typing.
export type PbtaFields = {
	roll: string;
	rollMode: PbtaRollMode;
	advanced: boolean;
};

export type PbtaFieldErrors = { roll?: string };

export const PBTA_DEFAULTS: PbtaFields = {
	roll: "",
	rollMode: "normal",
	advanced: false,
};

export const PBTA_ROLL_MODES: { value: PbtaRollMode; label: string }[] = [
	{ value: "normal", label: "Normal" },
	{ value: "advantage", label: "Advantage" },
	{ value: "disadvantage", label: "Disadvantage" },
];

export function pbtaFieldErrors(fields: PbtaFields): PbtaFieldErrors {
	const modifier = fields.roll.trim();
	if (modifier && !/^[+-]?\d+$/.test(modifier))
		return { roll: "Modifier must be a whole number, such as +1 or -2." };
	return {};
}

// The API rejects an empty roll, so a blank modifier is sent as 0.
export function pbtaRollString(modifier: string) {
	return modifier.trim() || "0";
}

export function pbtaOptions(fields: PbtaFields): PbtaRollOptions {
	return { roll_mode: fields.rollMode, advanced: fields.advanced };
}

export function pbtaOutcome(
	total: number,
	advanced: boolean,
): { label: string; color: "green" | "blue" | "red" } {
	if (advanced && total >= 12) return { label: "Critical hit", color: "green" };
	if (total >= 10) return { label: "Strong hit", color: "green" };
	if (total >= 7) return { label: "Weak hit", color: "blue" };
	return { label: "Miss", color: "red" };
}
