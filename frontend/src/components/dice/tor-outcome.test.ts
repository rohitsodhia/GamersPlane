import { describe, expect, it } from "vitest";
import type { TorRollSummary } from "#/queries/dice";
import { torOutcomeText } from "./tor-outcome";

const outcome = (overrides: Partial<TorRollSummary>) =>
	torOutcomeText({
		total: 10,
		sixes: 0,
		face: 7,
		adversary: false,
		miserable: false,
		target_number: null,
		...overrides,
	});

describe("torOutcomeText", () => {
	it("gives the total without a target, and counts sixes only if there are any", () => {
		expect(outcome({ sixes: 1 })).toEqual({
			headline: null,
			details: ["Total 10", "1 Success"],
		});
		expect(outcome({}).details).toEqual(["Total 10"]);
	});

	it("succeeds on meeting the target and fails below it, without counting sixes", () => {
		expect(outcome({ target_number: 10 })).toEqual({
			headline: "Success",
			details: ["Total 10"],
		});
		expect(outcome({ target_number: 11, sixes: 2 })).toEqual({
			headline: "Failure",
			details: ["Total 10"],
		});
	});

	it.each([
		[1, "Great success"],
		[2, "Extraordinary success"],
	])("raises a success with %i sixes to %s", (sixes, headline) => {
		expect(outcome({ target_number: 10, sixes }).headline).toBe(headline);
	});

	it.each([
		[{}, 12],
		[{ adversary: true }, 11],
		[{ adversary: true, miserable: true }, 11],
	])("succeeds automatically for %o on %i", (who, face) => {
		expect(outcome({ ...who, face, target_number: 99 })).toEqual({
			headline: "Automatic success",
			details: [],
		});
	});

	it("names an automatic success's level in the headline when it has sixes", () => {
		expect(outcome({ face: 12, sixes: 2 })).toEqual({
			headline: "Extraordinary success (automatic)",
			details: ["2 Successes"],
		});
	});

	it.each([
		[{}, 11],
		[{ adversary: true }, 12],
	])("treats the worst face for %o, %i, as an ordinary roll", (who, face) => {
		expect(outcome({ ...who, face, target_number: 11 }).headline).toBe("Failure");
	});

	it("fails a miserable hero on the Eye, with no details", () => {
		expect(outcome({ miserable: true, face: 11, target_number: 5, sixes: 2 })).toEqual({
			headline: "Automatic failure",
			details: [],
		});
	});
});
