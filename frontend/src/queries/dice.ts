import { ApiError, apiFetch } from "#/lib/api";

export type DiceComparator = "=" | "<" | "<=" | ">" | ">=";

export type DiceCondition = { op: DiceComparator; value: number };

export type BasicDiceTerm = {
	count: number;
	sides: number;
	sign: number;
	advantage: "adv" | "dis" | null;
	explode: boolean;
	/** `!!`; absent on rolls saved before compounding existed. */
	compound?: boolean;
	reroll: (DiceCondition & { once: boolean }) | null;
	keep_high: boolean | null;
	keep_count: number | null;
	success: DiceCondition | null;
	/** Display order only; absent on rolls saved before sorting existed. */
	sort?: "asc" | "desc" | null;
	/** One entry per die: its final value, or the chain of values when it exploded. */
	rolls: (number | number[])[];
	/** Parallel to `rolls`: the values that die's reroll replaced. */
	rerolled: number[][];
	dropped: number[];
	/** Indexes of the kept dice with at least one success. */
	hits: number[];
	/** Parallel to `rolls`: the successful positions in a chain that isn't compounded. */
	chain_hits?: number[][];
	successes: number | null;
	subtotal: number;
};

export type BasicRollGroup = {
	expression: string;
	terms: BasicDiceTerm[];
	modifier: number;
	total: number;
	/** The `vs` number; absent on rolls saved before targets existed. */
	target?: number | null;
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

export type TorFeatMode = "normal" | "favored" | "ill_favored";

/** What the outcome is derived from; all a viewer gets when the dice are hidden. */
export type TorRollSummary = {
	total: number;
	sixes: number;
	/** The kept Feat die. */
	face: number;
	adversary: boolean;
	miserable: boolean;
	target_number: number | null;
};

export type TorRollResult = {
	adversary: boolean;
	miserable: boolean;
	weary: boolean;
	target_number: number | null;
	feat_rolls: number[];
	/** Index into `feat_rolls` of the die that counts. */
	kept_index: number;
	rolls: number[];
	total: number;
};

export type TorRollOptions = {
	feat_mode: TorFeatMode;
	adversary: boolean;
	miserable: boolean;
	weary: boolean;
	target_number?: number;
};

export type PbtaRollMode = "normal" | "advantage" | "disadvantage";

/** What the outcome is derived from; all a viewer gets when the dice are hidden. */
export type PbtaRollSummary = {
	total: number;
	advanced: boolean;
};

export type PbtaRollResult = {
	rolls: number[];
	/** Index into `rolls` of the die that doesn't count. */
	dropped_index: number | null;
	modifier: number;
	advanced: boolean;
	total: number;
};

export type PbtaRollOptions = {
	roll_mode: PbtaRollMode;
	advanced: boolean;
};

export type DiceSystem = "basic" | "fate" | "fengshui" | "pbta" | "starwarsffg" | "tor";

export type RollDiceParams =
	| { system: "basic"; roll: string }
	| { system: "fate"; roll: string; modifier?: number }
	| { system: "fengshui"; roll: string; rollType?: FengShuiRollType }
	| ({ system: "pbta"; roll: string } & PbtaRollOptions)
	| { system: "starwarsffg"; roll: string }
	| ({ system: "tor"; roll: string } & TorRollOptions);

export type RollDiceResult =
	| BasicRollResult
	| FateRollResult
	| FengShuiRollResult
	| PbtaRollResult
	| StarWarsFFGRollResult
	| TorRollResult;

export async function rollDice(params: RollDiceParams): Promise<RollDiceResult> {
	const search = new URLSearchParams({ system: params.system, roll: params.roll });
	if (params.system === "fate" && params.modifier) {
		search.set("modifier", String(params.modifier));
	}
	if (params.system === "fengshui" && params.rollType) {
		search.set("roll_type", params.rollType);
	}
	if (params.system === "pbta") {
		search.set("roll_mode", params.roll_mode);
		search.set("advanced", String(params.advanced));
	}
	if (params.system === "tor") {
		search.set("feat_mode", params.feat_mode);
		search.set("adversary", String(params.adversary));
		search.set("miserable", String(params.miserable));
		search.set("weary", String(params.weary));
		if (params.target_number !== undefined)
			search.set("target_number", String(params.target_number));
	}

	const res = await apiFetch(`/tools/dice?${search.toString()}`);
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
}
