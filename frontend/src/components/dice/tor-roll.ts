import type { TorFeatMode, TorRollOptions } from "#/queries/dice";

export const TOR_EYE = 11;
export const TOR_RUNE = 12;
export const TOR_MAX_SUCCESS_DICE = 12;

// Numbers stay strings while typing.
export type TorFields = {
	roll: string;
	featMode: TorFeatMode;
	adversary: boolean;
	miserable: boolean;
	weary: boolean;
	targetNumber: string;
};

export type TorFieldErrors = { roll?: string; targetNumber?: string };

export const TOR_DEFAULTS: TorFields = {
	roll: "",
	featMode: "normal",
	adversary: false,
	miserable: false,
	weary: false,
	targetNumber: "",
};

export const TOR_FEAT_MODES: { value: TorFeatMode; label: string }[] = [
	{ value: "normal", label: "Normal" },
	{ value: "favored", label: "Favored" },
	{ value: "ill_favored", label: "Ill-favored" },
];

function isWholeNumberIn(text: string, min: number, max = Number.POSITIVE_INFINITY) {
	const trimmed = text.trim();
	return /^\d+$/.test(trimmed) && Number(trimmed) >= min && Number(trimmed) <= max;
}

export function torFieldErrors(fields: TorFields): TorFieldErrors {
	const errors: TorFieldErrors = {};
	if (!isWholeNumberIn(fields.roll, 0, TOR_MAX_SUCCESS_DICE))
		errors.roll = `Success dice must be a whole number from 0 to ${TOR_MAX_SUCCESS_DICE}.`;
	if (fields.targetNumber.trim() && !isWholeNumberIn(fields.targetNumber, 1))
		errors.targetNumber = "Target number must be at least 1.";
	return errors;
}

// The form's message, or null when nothing is wrong.
export function torErrorMessage(errors: TorFieldErrors): string | null {
	return Object.values(errors).join(" ") || null;
}

export function torOptions(fields: TorFields): TorRollOptions {
	return {
		feat_mode: fields.featMode,
		adversary: fields.adversary,
		miserable: fields.miserable,
		weary: fields.weary,
		...(fields.targetNumber.trim() && {
			target_number: Number(fields.targetNumber.trim()),
		}),
	};
}
