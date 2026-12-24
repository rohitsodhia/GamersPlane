import { describe, expect, it } from "vitest";
import presets from "#/data/dice-presets.json";
import {
	addPreset,
	type DiceRulePreset,
	draftsError,
	draftsToRules,
	emptyDraft,
	sampleValue,
	toDraft,
} from "./dice-rule-draft";
import { type DiceRule, diceRuleError, faceMatches, normalizeFace } from "./dice-rules";

const stored: DiceRule = {
	die: "d6",
	face: "4-5",
	style: "info underline invert",
	reason: "Hit",
	append_text: "Head",
	replace_text: null,
	hide_total: true,
};

const preset: DiceRulePreset = {
	name: "Test",
	rules: [{ die: "d20", face: "20", style: "success bold" }],
};

describe("dice presets", () => {
	it.each(presets)("$name only has valid rules", ({ rules }) => {
		expect(rules.length).toBeGreaterThan(0);
		for (const rule of rules) expect(diceRuleError(rule)).toBeNull();
	});
});

describe("rule drafts", () => {
	it("loads a stored rule and sends it back unchanged", () => {
		expect(draftsToRules([toDraft(stored, "a")])).toEqual([stored]);
	});

	it("trims what was typed and drops the spaces in a face", () => {
		const draft = {
			...emptyDraft(),
			die: " d20 ",
			face: " >= 5 ",
			reason: "  ",
			replaceText: " X ",
		};

		expect(draftsToRules([draft])).toEqual([
			{
				die: "d20",
				face: ">=5",
				style: null,
				reason: null,
				append_text: null,
				replace_text: "X",
				hide_total: false,
			},
		]);
	});

	it("copies a preset's rules after the existing ones, with their own keys", () => {
		const drafts = addPreset(addPreset([toDraft(stored, "a")], preset) ?? [], preset);

		expect(draftsToRules(drafts ?? []).slice(1)).toEqual([
			expect.objectContaining({ die: "d20", face: "20", style: "success bold" }),
			expect.objectContaining({ die: "d20", face: "20", style: "success bold" }),
		]);
		expect(new Set(drafts?.map((draft) => draft.key)).size).toBe(3);
	});

	it("refuses a preset that would pass 100 rules", () => {
		const drafts = Array.from({ length: 99 }, (_, i) => toDraft(stored, `${i}`));

		expect(addPreset(drafts, preset)).toHaveLength(100);
		expect(addPreset([...drafts, emptyDraft()], preset)).toBeNull();
	});

	it("names the rule, or counts the rules, that stop a save", () => {
		const good = toDraft(stored, "a");

		expect(draftsError([good])).toBeUndefined();
		expect(draftsError([good, emptyDraft()])).toBe("Fix dice rule 2 before saving.");
		expect(draftsError([emptyDraft(), emptyDraft()])).toBe(
			"Fix 2 dice rules before saving.",
		);
	});

	it.each(["5", "=5", ">=5", ">5", "> 5", "<=5", "<5", "4-6"])(
		"samples a number matching %s",
		(face) => {
			expect(faceMatches(normalizeFace(face), sampleValue(face))).toBe(true);
		},
	);
});
