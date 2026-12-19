import { ApiError, apiFetch } from "#/lib/api";

export type DiceComparator = "=" | "<" | "<=" | ">" | ">=";

export type DiceCondition = { op: DiceComparator; value: number };

export type BasicDiceTerm = {
	count: number;
	sides: number;
	sign: number;
	advantage: "adv" | "dis" | null;
	explode: boolean;
	reroll: (DiceCondition & { once: boolean }) | null;
	keep_high: boolean | null;
	keep_count: number | null;
	success: DiceCondition | null;
	/** One entry per die: its final value, or the chain of values when it exploded. */
	rolls: (number | number[])[];
	/** Parallel to `rolls`: the values that die's reroll replaced. */
	rerolled: number[][];
	dropped: number[];
	/** Indexes of the kept dice that met the success target. */
	hits: number[];
	successes: number | null;
	subtotal: number;
};

export type BasicRollGroup = {
	expression: string;
	terms: BasicDiceTerm[];
	modifier: number;
	total: number;
};

export type BasicRollResult = {
	groups: BasicRollGroup[];
	total: number;
};

export type FateRollResult = {
	rolls: number[];
	modifier: number;
	positive: number;
	blank: number;
	negative: number;
	total: number;
};

export type FengShuiRollType = "standard" | "fortune" | "closed";

export type FengShuiRollResult = {
	type: FengShuiRollType;
	action_value: number;
	positive: number[];
	negative: number[];
	extra: number | null;
	total: number;
};

export type StarWarsFFGDieType =
	| "ability"
	| "proficiency"
	| "boost"
	| "difficulty"
	| "challenge"
	| "setback"
	| "force";

export const STARWARS_DICE: { type: StarWarsFFGDieType; label: string }[] = [
	{ type: "ability", label: "Ability" },
	{ type: "difficulty", label: "Difficulty" },
	{ type: "proficiency", label: "Proficiency" },
	{ type: "challenge", label: "Challenge" },
	{ type: "boost", label: "Boost" },
	{ type: "setback", label: "Setback" },
	{ type: "force", label: "Force" },
];

export type StarWarsFFGIcon =
	| "success"
	| "advantage"
	| "triumph"
	| "failure"
	| "threat"
	| "despair"
	| "whiteDot"
	| "blackDot";

export type StarWarsFFGRollTerm = {
	die: StarWarsFFGDieType;
	result: string;
};

export type StarWarsFFGRollResult = {
	rolls: StarWarsFFGRollTerm[];
	totals: Record<StarWarsFFGIcon, number>;
	net_success: number;
	net_advantage: number;
};

export type DiceSystem = "basic" | "fate" | "fengshui" | "starwarsffg";

export type RollDiceParams =
	| { system: "basic"; roll: string }
	| { system: "fate"; roll: string; modifier?: number }
	| { system: "fengshui"; roll: string; rollType?: FengShuiRollType }
	| { system: "starwarsffg"; roll: string };

export type RollDiceResult =
	BasicRollResult | FateRollResult | FengShuiRollResult | StarWarsFFGRollResult;

export async function rollDice(params: RollDiceParams): Promise<RollDiceResult> {
	const search = new URLSearchParams({ system: params.system, roll: params.roll });
	if (params.system === "fate" && params.modifier) {
		search.set("modifier", String(params.modifier));
	}
	if (params.system === "fengshui" && params.rollType) {
		search.set("roll_type", params.rollType);
	}

	const res = await apiFetch(`/tools/dice?${search.toString()}`);
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
}
