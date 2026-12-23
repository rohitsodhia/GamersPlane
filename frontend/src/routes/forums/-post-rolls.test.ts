import { describe, expect, it } from "vitest";
import type { PostRoll } from "#/queries/posts";
import {
	changedRollVisibility,
	hiddenTag,
	initialVisibility,
	rollDisplay,
	rollParens,
	summaryLines,
} from "./-post-rolls";

function roll(overrides: Partial<PostRoll> = {}): PostRoll {
	return {
		id: 1,
		type: "basic",
		reason: "Attack",
		input: "2d6",
		options: {},
		result: { groups: [], total: 7 },
		summary: null,
		hide_reason: false,
		hide_dice: false,
		hide_result: false,
		...overrides,
	};
}

describe("rollDisplay", () => {
	it("marks what the author set as hidden from others while still seeing it", () => {
		const display = rollDisplay(
			roll({ hide_reason: true, hide_dice: true, hide_result: true }),
		);
		expect(display.hiddenFromOthers).toEqual({
			reason: true,
			dice: true,
			result: true,
		});
		expect(display.reasonWithheld).toBe(false);
		expect(display.resultWithheld).toBe(false);
	});

	it("treats a redacted reason as withheld and not as hidden-from-others", () => {
		const display = rollDisplay(roll({ reason: null, hide_reason: true }));
		expect(display.reasonWithheld).toBe(true);
		expect(display.hiddenFromOthers.reason).toBe(false);
	});

	it("shows only the outcome when the dice are hidden but the result isn't", () => {
		const display = rollDisplay(
			roll({
				input: null,
				options: null,
				result: null,
				summary: { total: 7 },
				hide_dice: true,
			}),
		);
		expect(display.inputWithheld).toBe(true);
		expect(display.summaryOnly).toBe(true);
		expect(display.resultWithheld).toBe(false);
		expect(display.hiddenFromOthers.dice).toBe(false);
	});

	it("withholds the result when neither result nor summary is present", () => {
		const display = rollDisplay(roll({ result: null, hide_result: true }));
		expect(display.resultWithheld).toBe(true);
		expect(display.summaryOnly).toBe(false);
		expect(display.inputWithheld).toBe(false);
	});
});

describe("hiddenTag", () => {
	const flags = (reason: boolean, dice: boolean, result: boolean) => ({
		reason,
		dice,
		result,
	});

	it("is null when nothing is hidden from others", () => {
		expect(hiddenTag(flags(false, false, false))).toBeNull();
	});

	it("names a single hidden part", () => {
		expect(hiddenTag(flags(true, false, false))).toBe("Reason hidden");
		expect(hiddenTag(flags(false, false, true))).toBe("Result hidden");
	});

	it("joins two hidden parts in a fixed order", () => {
		expect(hiddenTag(flags(true, true, false))).toBe("Reason & dice hidden");
		expect(hiddenTag(flags(false, true, true))).toBe("Dice & result hidden");
	});

	it("says all hidden when every part is", () => {
		expect(hiddenTag(flags(true, true, true))).toBe("All hidden");
	});
});

describe("rollParens", () => {
	it("is null when the dice are withheld", () => {
		expect(rollParens(roll({ input: null, options: null }))).toBeNull();
	});

	it("shows a non-zero fate modifier with its sign", () => {
		const fate = { type: "fate" as const, input: "4" };
		expect(rollParens(roll({ ...fate, options: { modifier: 2 } }))).toBe("4, +2");
		expect(rollParens(roll({ ...fate, options: { modifier: -1 } }))).toBe("4, -1");
		expect(rollParens(roll({ ...fate, options: { modifier: 0 } }))).toBe("4");
	});

	it("shows a feng shui roll type other than standard", () => {
		const fengshui = { type: "fengshui" as const, input: "12" };
		expect(rollParens(roll({ ...fengshui, options: { roll_type: "fortune" } }))).toBe(
			"12, Fortune",
		);
		expect(rollParens(roll({ ...fengshui, options: { roll_type: "standard" } }))).toBe(
			"12",
		);
	});

	it("shows a One Ring pool, leaving out default options", () => {
		const tor = { type: "tor" as const, input: "3" };
		const defaults = {
			feat_mode: "normal",
			adversary: false,
			miserable: false,
			weary: false,
		};

		expect(rollParens(roll({ ...tor, options: defaults }))).toBe("1d12 + 3d6");
		expect(
			rollParens(
				roll({
					...tor,
					options: {
						...defaults,
						feat_mode: "favored",
						weary: true,
						target_number: 14,
					},
				}),
			),
		).toBe("2d12 + 3d6, Favored, Weary, TN 14");
	});

	it("names a One Ring adversary or miserable roller, and drops an empty pool", () => {
		const tor = { type: "tor" as const, input: "0" };
		const both = { adversary: true, miserable: true, feat_mode: "ill_favored" };

		expect(rollParens(roll({ ...tor, options: both }))).toBe(
			"2d12, Adversary, Ill-favored",
		);
		expect(rollParens(roll({ ...tor, options: { miserable: true } }))).toBe(
			"1d12, Miserable",
		);
	});

	it("shows a PbtA roll's signed modifier, leaving out default options", () => {
		const pbta = { type: "pbta" as const };
		const defaults = { roll_mode: "normal", advanced: false };

		expect(rollParens(roll({ ...pbta, input: "0", options: defaults }))).toBe("2d6");
		expect(rollParens(roll({ ...pbta, input: "-2", options: defaults }))).toBe("2d6-2");
		expect(
			rollParens(
				roll({
					...pbta,
					input: "1",
					options: { roll_mode: "advantage", advanced: true },
				}),
			),
		).toBe("2d6+1, Advantage, Advanced move");
	});

	it("ignores options that belong to another system", () => {
		expect(
			rollParens(roll({ type: "fate", input: "4", options: { roll_type: "fortune" } })),
		).toBe("4");
	});
});

describe("summaryLines", () => {
	it("gives a line per basic roll without adding them together", () => {
		expect(
			summaryLines({
				groups: [
					{ total: 1, successes: true },
					{ total: 17, successes: false },
				],
			}),
		).toEqual(["Successes = 1", "Total: 17"]);
	});

	it("names the target, which the hidden roll text would have shown", () => {
		expect(
			summaryLines({
				groups: [
					{ total: 18, successes: false, target: 15 },
					{ total: 2, successes: true, target: 3 },
				],
			}),
		).toEqual(["Total: 18 vs 15 · Success", "Successes = 2 vs 3 · Failed"]);
	});

	it("gives the total for summaries with one", () => {
		expect(summaryLines({ total: 12 })).toEqual(["Total: 12"]);
	});

	it("names the outcome of a PbtA summary ahead of its total", () => {
		expect(summaryLines({ total: 12, advanced: true })).toEqual([
			"Critical hit · Total 12",
		]);
	});

	it("gives the outcome of a One Ring summary rather than only its total", () => {
		const summary = {
			total: 8,
			sixes: 0,
			face: 5,
			adversary: false,
			miserable: false,
		};
		expect(summaryLines({ ...summary, target_number: 14 })).toEqual([
			"Failure · Total 8",
		]);
		expect(summaryLines({ ...summary, target_number: null, face: 12 })).toEqual([
			"Automatic success",
		]);
		expect(summaryLines({ ...summary, target_number: null, sixes: 1 })).toEqual([
			"Total 8 · 1 Success",
		]);
	});

	it("gives the net outcome of a Star Wars FFG roll", () => {
		expect(
			summaryLines({ net_success: 2, net_advantage: -1, triumph: 1, despair: 0 }),
		).toEqual(["Result: 2 Success, 1 Threat, 1 Triumph"]);
		expect(
			summaryLines({ net_success: -1, net_advantage: 3, triumph: 0, despair: 1 }),
		).toEqual(["Result: 1 Failure, 3 Advantage, 1 Despair"]);
	});

	it("fails a Star Wars FFG roll that nets out to nothing, keeping any Triumph", () => {
		expect(
			summaryLines({ net_success: 0, net_advantage: 0, triumph: 0, despair: 0 }),
		).toEqual(["Result: Failed"]);
		expect(
			summaryLines({ net_success: 0, net_advantage: 0, triumph: 1, despair: 0 }),
		).toEqual(["Result: Failed, 1 Triumph"]);
		expect(
			summaryLines({ net_success: 0, net_advantage: 2, triumph: 0, despair: 0 }),
		).toEqual(["Result: Failed, 2 Advantage"]);
	});
});

describe("changedRollVisibility", () => {
	const rolls = [
		roll({ id: 1 }),
		roll({ id: 2, hide_dice: true }),
		roll({ id: 3, hide_result: true }),
	];

	it("sends nothing when the flags are untouched", () => {
		expect(changedRollVisibility(rolls, initialVisibility(rolls))).toEqual([]);
	});

	it("sends only the rolls whose flags changed, with all three flags", () => {
		const flags = initialVisibility(rolls);
		flags[1] = { ...flags[1], hideReason: true };
		flags[3] = { ...flags[3], hideResult: false };
		expect(changedRollVisibility(rolls, flags)).toEqual([
			{ id: 1, hide_reason: true, hide_dice: false, hide_result: false },
			{ id: 3, hide_reason: false, hide_dice: false, hide_result: false },
		]);
	});

	it("ignores a roll with no edit state", () => {
		expect(changedRollVisibility(rolls, {})).toEqual([]);
	});
});
