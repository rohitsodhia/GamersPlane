import { describe, expect, it } from "vitest";
import {
	type DiceRule,
	type DiceRuleFields,
	diceRuleError,
	dieEffects,
	faceMatches,
} from "./dice-rules";

const rule = (overrides: Partial<DiceRule>): DiceRule => ({
	die: "d20",
	face: "20",
	style: null,
	reason: null,
	append_text: null,
	replace_text: null,
	hide_total: false,
	...overrides,
});

describe("diceRuleError", () => {
	const fields = (overrides: Partial<DiceRuleFields>): DiceRuleFields => ({
		die: "d20",
		face: "20",
		style: "bold",
		...overrides,
	});

	it.each(["d2", "d1000", "d%", " d20 "])("accepts the die %j", (die) => {
		expect(diceRuleError(fields({ die }))).toBeNull();
	});

	it.each(["", "d1", "d1001", "d06", "20", "D6"])("rejects the die %j", (die) => {
		expect(diceRuleError(fields({ die }))).toMatch(/^Die/);
	});

	it.each(["20", "=20", ">= 5", ">5", "<=3", "<3", "4 - 6", "4-4"])(
		"accepts the face %j",
		(face) => {
			expect(diceRuleError(fields({ face }))).toBeNull();
		},
	);

	it.each(["", "a", "12345", "1 0", "=>5", "6-4", "1-2-3"])(
		"rejects the face %j",
		(face) => {
			expect(diceRuleError(fields({ face }))).toMatch(/face/i);
		},
	);

	it("needs something for the rule to do", () => {
		const bare = fields({ style: null, append_text: "  " });

		expect(diceRuleError(bare)).toMatch(/^Add a style/);
		for (const effect of [
			{ append_text: "Head" },
			{ replace_text: "X" },
			{ hide_total: true },
		]) {
			expect(diceRuleError({ ...bare, ...effect })).toBeNull();
		}
	});

	it.each([
		["reason", 100],
		["append_text", 40],
		["replace_text", 40],
	] as const)("limits %s to %i characters", (key, max) => {
		// Emoji are two UTF-16 units but one character to the API.
		expect(diceRuleError(fields({ [key]: "💥".repeat(max) }))).toBeNull();
		expect(diceRuleError(fields({ [key]: "a".repeat(max + 1) }))).not.toBeNull();
	});
});

describe("faceMatches", () => {
	it.each([
		["5", [5], [4, 6]],
		["=5", [5], [4, 6]],
		[">=5", [5, 6], [4]],
		[">5", [6], [5]],
		["<=5", [4, 5], [6]],
		["<5", [4], [5]],
		["4-6", [4, 5, 6], [3, 7]],
	])("matches %s", (face, hits, misses) => {
		for (const value of hits) expect(faceMatches(face, value)).toBe(true);
		for (const value of misses) expect(faceMatches(face, value)).toBe(false);
	});
});

describe("dieEffects", () => {
	it("only applies rules for the die's size, with d% meaning d100", () => {
		const rules = [rule({ die: "d%", face: "20", hide_total: true })];

		expect(dieEffects(rules, 20, 20, null)).toBeNull();
		expect(dieEffects(rules, 100, 20, null)).not.toBeNull();
		expect(dieEffects([rule({ die: "d20" })], 6, 20, null)).toBeNull();
	});

	it("combines styles and lets the later rule win for color and text", () => {
		const rules = [
			rule({
				style: "success bold",
				append_text: "first",
				replace_text: "A",
				hide_total: true,
			}),
			rule({
				style: "fail underline",
				append_text: "second",
				replace_text: "B",
			}),
			// Unset values must not clear what an earlier rule set.
			rule({ style: "invert" }),
		];

		expect(dieEffects(rules, 20, 20, null)).toEqual({
			color: "fail",
			bold: true,
			underline: true,
			invert: true,
			appendText: "second",
			replaceText: "B",
			hideTotal: true,
		});
	});

	it("matches a rule's reason anywhere in the roll's reason, ignoring case", () => {
		const rules = [rule({ reason: "LocAtion" })];

		expect(dieEffects(rules, 20, 20, "Hit LOCATION roll")).not.toBeNull();
		expect(dieEffects(rules, 20, 20, "Attack")).toBeNull();
		expect(dieEffects(rules, 20, 20, null)).toBeNull();
	});
});
