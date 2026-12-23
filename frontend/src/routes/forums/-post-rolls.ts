import { targetOutcome } from "#/components/dice/basic-outcome";
import { PBTA_ROLL_MODES, pbtaOutcome } from "#/components/dice/pbta-roll";
import { torOutcomeText } from "#/components/dice/tor-outcome";
import { TOR_FEAT_MODES } from "#/components/dice/tor-roll";
import type { DiceSystem } from "#/queries/dice";
import type { PostRoll, PostRollSummary, RollVisibilityInput } from "#/queries/posts";

export const SYSTEM_LABELS: Record<DiceSystem, string> = {
	basic: "Basic",
	fate: "Fate",
	fengshui: "Feng Shui",
	pbta: "PbtA",
	starwarsffg: "Star Wars FFG",
	tor: "The One Ring",
};

export type RollDisplay = {
	// Withheld from this viewer (null, as opposed to a roll with no reason).
	reasonWithheld: boolean;
	inputWithheld: boolean;
	resultWithheld: boolean;
	// Only the outcome is visible: dice hidden, result not.
	summaryOnly: boolean;
	// For viewers who see everything, the parts other people can't see.
	hiddenFromOthers: { reason: boolean; dice: boolean; result: boolean };
};

// A viewer who sees everything is recognised by a flag being set while the field
// it hides is still present.
export function rollDisplay(roll: PostRoll): RollDisplay {
	return {
		reasonWithheld: roll.reason === null,
		inputWithheld: roll.input === null,
		resultWithheld: roll.result === null && roll.summary === null,
		summaryOnly: roll.result === null && roll.summary !== null,
		hiddenFromOthers: {
			reason: roll.hide_reason && roll.reason !== null,
			dice: roll.hide_dice && roll.input !== null,
			result: roll.hide_result && roll.result !== null,
		},
	};
}

// The muted tag a viewer who sees everything gets, naming what others can't see.
export function hiddenTag(
	hiddenFromOthers: RollDisplay["hiddenFromOthers"],
): string | null {
	const parts: string[] = [];
	if (hiddenFromOthers.reason) parts.push("reason");
	if (hiddenFromOthers.dice) parts.push("dice");
	if (hiddenFromOthers.result) parts.push("result");
	if (parts.length === 0) return null;
	if (parts.length === 3) return "All hidden";
	const [first, ...rest] = parts;
	return `${first[0].toUpperCase()}${first.slice(1)}${rest.map((part) => ` & ${part}`).join("")} hidden`;
}

function torParens(input: string, options: Record<string, unknown>): string {
	const featMode = options["feat_mode"];
	const featDice = featMode === "favored" || featMode === "ill_favored" ? 2 : 1;
	const successDice = Number(input);
	const parts = [
		successDice > 0 ? `${featDice}d12 + ${successDice}d6` : `${featDice}d12`,
	];
	if (options["adversary"] === true) parts.push("Adversary");
	else if (options["miserable"] === true) parts.push("Miserable");
	const mode = TOR_FEAT_MODES.find(({ value }) => value === featMode);
	if (mode && mode.value !== "normal") parts.push(mode.label);
	if (options["weary"] === true) parts.push("Weary");
	const target = options["target_number"];
	if (typeof target === "number") parts.push(`TN ${target}`);
	return parts.join(", ");
}

function pbtaParens(input: string, options: Record<string, unknown>): string {
	const modifier = Number(input);
	const sign = modifier > 0 ? "+" : "";
	const parts = [modifier === 0 ? "2d6" : `2d6${sign}${modifier}`];
	const mode = PBTA_ROLL_MODES.find(({ value }) => value === options["roll_mode"]);
	if (mode && mode.value !== "normal") parts.push(mode.label);
	if (options["advanced"] === true) parts.push("Advanced move");
	return parts.join(", ");
}

// The parenthesised part of a roll's first line: the dice plus any option that
// changed the roll. Null when the viewer can't see the dice.
export function rollParens(roll: PostRoll): string | null {
	if (roll.input === null) return null;
	const options = roll.options ?? {};
	if (roll.type === "pbta") return pbtaParens(roll.input, options);
	if (roll.type === "tor") return torParens(roll.input, options);
	const parts = [roll.input];
	if (roll.type === "fate" && typeof options["modifier"] === "number") {
		if (options["modifier"] !== 0) {
			parts.push(`${options["modifier"] > 0 ? "+" : ""}${options["modifier"]}`);
		}
	}
	if (
		roll.type === "fengshui" &&
		typeof options["roll_type"] === "string" &&
		options["roll_type"] !== "standard"
	) {
		const rollType = options["roll_type"];
		parts.push(`${rollType[0].toUpperCase()}${rollType.slice(1)}`);
	}
	return parts.join(", ");
}

export function summaryLines(summary: PostRollSummary): string[] {
	if ("face" in summary) {
		const { headline, details } = torOutcomeText(summary);
		return [[headline, ...details].filter(Boolean).join(" · ")];
	}
	if ("advanced" in summary) {
		const { label } = pbtaOutcome(summary.total, summary.advanced);
		return [`${label} · Total ${summary.total}`];
	}
	if ("total" in summary) return [`Total: ${summary.total}`];
	if ("groups" in summary) {
		return summary.groups.map(({ total, successes, target }) => {
			const line = `${successes ? "Successes =" : "Total:"} ${total}`;
			if (target == null) return line;
			return `${line} vs ${target} · ${targetOutcome(total, target).label}`;
		});
	}
	const parts: string[] = [];
	if (summary.net_success === 0) parts.push("Failed");
	if (summary.net_success !== 0) {
		parts.push(
			`${Math.abs(summary.net_success)} ${summary.net_success > 0 ? "Success" : "Failure"}`,
		);
	}
	if (summary.net_advantage !== 0) {
		parts.push(
			`${Math.abs(summary.net_advantage)} ${summary.net_advantage > 0 ? "Advantage" : "Threat"}`,
		);
	}
	if (summary.triumph) parts.push(`${summary.triumph} Triumph`);
	if (summary.despair) parts.push(`${summary.despair} Despair`);
	return [`Result: ${parts.join(", ")}`];
}

// The edit form's state for one roll's visibility flags.
export type VisibilityFlags = {
	hideReason: boolean;
	hideDice: boolean;
	hideResult: boolean;
};

export function initialVisibility(rolls: PostRoll[]): Record<number, VisibilityFlags> {
	return Object.fromEntries(
		rolls.map((roll) => [
			roll.id,
			{
				hideReason: roll.hide_reason,
				hideDice: roll.hide_dice,
				hideResult: roll.hide_result,
			},
		]),
	);
}

// Only the rolls whose flags differ from what the post has are sent.
export function changedRollVisibility(
	rolls: PostRoll[],
	flags: Record<number, VisibilityFlags>,
): RollVisibilityInput[] {
	return rolls.flatMap((roll): RollVisibilityInput[] => {
		const edited = flags[roll.id];
		if (
			!edited ||
			(edited.hideReason === roll.hide_reason &&
				edited.hideDice === roll.hide_dice &&
				edited.hideResult === roll.hide_result)
		)
			return [];
		return [
			{
				id: roll.id,
				hide_reason: edited.hideReason,
				hide_dice: edited.hideDice,
				hide_result: edited.hideResult,
			},
		];
	});
}
