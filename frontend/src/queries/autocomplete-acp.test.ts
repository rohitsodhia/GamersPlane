import { describe, expect, it } from "vitest";
import { ApiError } from "#/lib/api";
import {
	addResultMessage,
	autocompleteErrorMessage,
	deleteListMessage,
	type TermList,
	termLines,
	usedLabel,
} from "./autocomplete-acp";

describe("termLines", () => {
	it("trims each line and drops blank ones", () => {
		expect(termLines("  Arcana \r\n\n   \nSleight of Hand\n")).toEqual([
			"Arcana",
			"Sleight of Hand",
		]);
	});
});

describe("addResultMessage", () => {
	it.each([
		[{ added: 12, approved: 0, unchanged: 0 }, "Added 12 terms."],
		[{ added: 1, approved: 0, unchanged: 2 }, "Added 1 term, 2 were already there."],
		[
			{ added: 0, approved: 3, unchanged: 1 },
			"Added 0 terms, approved 3 that had been waiting or rejected, and 1 was already there.",
		],
	])("describes %o", (result, message) => {
		expect(addResultMessage(result)).toBe(message);
	});
});

describe("usedLabel", () => {
	it.each([
		[0, "not used"],
		[1, "used once"],
		[2, "used 2 times"],
	])("describes %i uses", (count, label) => {
		expect(usedLabel(count)).toBe(label);
	});
});

describe("autocompleteErrorMessage", () => {
	const generic = "Something went wrong. Please try again.";
	const apiError = (status: number, detail?: string) =>
		new ApiError(status, detail ? [{ code: "x", detail }] : []);

	it.each([
		[apiError(409, "Already there"), "Already there"],
		[apiError(409), generic],
		[apiError(403, "Nope"), "You don't have permission to manage autocomplete."],
		[apiError(404, "Term not found"), "That no longer exists. Reload the page."],
		[apiError(500, "Traceback"), generic],
	])("turns %o into a safe message", (error, message) => {
		expect(autocompleteErrorMessage(error)).toBe(message);
	});
});

describe("deleteListMessage", () => {
	const list: TermList = {
		id: 1,
		system_id: "dnd5",
		system_name: "D&D 5e",
		key: "skill",
		label: "Skills",
		pending_count: 0,
		approved_count: 0,
		rejected_count: 0,
	};

	it("counts terms of every status", () => {
		expect(
			deleteListMessage({
				...list,
				pending_count: 1,
				approved_count: 2,
				rejected_count: 3,
			}),
		).toContain("Its 6 terms will be deleted too.");
	});

	it("says when there are none", () => {
		expect(deleteListMessage(list)).toContain("It has no terms.");
	});
});
