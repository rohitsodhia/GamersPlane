import { describe, expect, it, vi } from "vitest";
import { ApiError } from "#/lib/api";
import { DEFAULT_BACKGROUND_SETTINGS } from "#/lib/game-background";
import {
	apiErrorText,
	type BackgroundDraft,
	errorMessage,
	saveGameWithBackground,
} from "./-game-save";

const file = new File(["x"], "bg.png", { type: "image/png" });
const draft = (changes: Partial<BackgroundDraft> = {}): BackgroundDraft => ({
	file: null,
	removed: false,
	settings: DEFAULT_BACKGROUND_SETTINGS,
	...changes,
});

function makeOps() {
	const calls: string[] = [];
	const record = (name: string) =>
		vi.fn(async (...args: unknown[]) => {
			calls.push(name);
			return { id: 7, args };
		});
	return {
		calls,
		ops: {
			create: record("create"),
			update: record("update"),
			upload: record("upload"),
			remove: record("remove"),
		},
	};
}

describe("saveGameWithBackground, editing", () => {
	it("uploads before patching with the settings", async () => {
		const { calls, ops } = makeOps();
		await saveGameWithBackground({
			gameId: 3,
			hasExistingImage: false,
			draft: draft({ file }),
			ops,
		});
		expect(calls).toEqual(["upload", "update"]);
		expect(ops.update).toHaveBeenCalledWith(3, {
			background: DEFAULT_BACKGROUND_SETTINGS,
		});
	});

	it("deletes a removed image and patches with no background settings", async () => {
		const { calls, ops } = makeOps();
		await saveGameWithBackground({
			gameId: 3,
			hasExistingImage: true,
			draft: draft({ removed: true }),
			ops,
		});
		expect(calls).toEqual(["remove", "update"]);
		expect(ops.update).toHaveBeenCalledWith(3, null);
	});

	it("keeps an existing image's settings without touching the image", async () => {
		const { calls, ops } = makeOps();
		await saveGameWithBackground({
			gameId: 3,
			hasExistingImage: true,
			draft: draft(),
			ops,
		});
		expect(calls).toEqual(["update"]);
		expect(ops.update).toHaveBeenCalledWith(3, {
			background: DEFAULT_BACKGROUND_SETTINGS,
		});
	});

	it("uploads a staged file even when the old image was marked removed", async () => {
		const { calls, ops } = makeOps();
		await saveGameWithBackground({
			gameId: 3,
			hasExistingImage: true,
			draft: draft({ file, removed: true }),
			ops,
		});
		expect(calls).toEqual(["upload", "update"]);
		expect(ops.remove).not.toHaveBeenCalled();
		expect(ops.update).toHaveBeenCalledWith(3, {
			background: DEFAULT_BACKGROUND_SETTINGS,
		});
	});

	it("does not patch when the upload fails", async () => {
		const { ops } = makeOps();
		ops.upload.mockRejectedValueOnce(new Error("bad file"));
		await expect(
			saveGameWithBackground({
				gameId: 3,
				hasExistingImage: false,
				draft: draft({ file }),
				ops,
			}),
		).rejects.toThrow("bad file");
		expect(ops.update).not.toHaveBeenCalled();
	});
});

const diceRules = [
	{
		die: "d20",
		face: "20",
		style: "bold",
		reason: null,
		append_text: null,
		replace_text: null,
		hide_total: false,
	},
];

describe("saveGameWithBackground, dice rules", () => {
	const edit = { gameId: 3, hasExistingImage: false, draft: draft() };

	it("sends rules on edit without a background", async () => {
		const { ops } = makeOps();
		await saveGameWithBackground({ ...edit, diceRules, ops });
		expect(ops.update).toHaveBeenCalledWith(3, {
			background: null,
			dice_rules: diceRules,
		});
	});

	it("sends an empty list when every stored rule was removed", async () => {
		const { ops } = makeOps();
		await saveGameWithBackground({
			...edit,
			diceRules: [],
			hadDiceRules: true,
			ops,
		});
		expect(ops.update).toHaveBeenCalledWith(3, {
			background: null,
			dice_rules: [],
		});
	});
});

describe("apiErrorText", () => {
	it.each([
		["advanced_options.dice_rules.0.die", "Dice rule 1 (die): Bad."],
		["advanced_options.dice_rules.2.append_text", "Dice rule 3 (append text): Bad."],
		["advanced_options.dice_rules.1", "Dice rule 2: Bad."],
		["advanced_options.dice_rules", "Dice rules: Bad."],
		["title", "Bad."],
	])("reads %s", (field, expected) => {
		expect(apiErrorText({ field, code: "validation_error", detail: "Bad." })).toBe(
			expected,
		);
	});
});

describe("errorMessage", () => {
	it("joins an ApiError's details with a space", () => {
		const error = new ApiError(400, [
			{ code: "a", detail: "First problem." },
			{ code: "b", detail: "Second problem." },
		]);
		expect(errorMessage(error)).toBe("First problem. Second problem.");
	});

	it("uses a plain Error's message", () => {
		expect(errorMessage(new Error("boom"))).toBe("boom");
	});

	it("falls back for anything else", () => {
		expect(errorMessage("nope")).toBe("Something went wrong.");
	});
});

describe("saveGameWithBackground, creating", () => {
	it("creates without background settings and stops when no file is staged", async () => {
		const { calls, ops } = makeOps();
		const result = await saveGameWithBackground({
			gameId: undefined,
			hasExistingImage: false,
			draft: draft(),
			ops,
		});
		expect(calls).toEqual(["create"]);
		expect(ops.create).toHaveBeenCalledWith(null);
		expect(result).toEqual({ id: 7, backgroundError: null });
	});

	it("uploads then patches the new game when a file is staged", async () => {
		const { calls, ops } = makeOps();
		await saveGameWithBackground({
			gameId: undefined,
			hasExistingImage: false,
			draft: draft({ file }),
			diceRules,
			ops,
		});
		expect(calls).toEqual(["create", "upload", "update"]);
		// The rules go in the create, so a failed upload can't lose them.
		expect(ops.create).toHaveBeenCalledWith({
			background: null,
			dice_rules: diceRules,
		});
		expect(ops.update).toHaveBeenCalledWith(7, {
			background: DEFAULT_BACKGROUND_SETTINGS,
		});
	});

	it("returns the new id and the message when the upload fails", async () => {
		const { ops } = makeOps();
		ops.upload.mockRejectedValueOnce(new Error("too big"));
		const result = await saveGameWithBackground({
			gameId: undefined,
			hasExistingImage: false,
			draft: draft({ file }),
			ops,
		});
		expect(result).toEqual({ id: 7, backgroundError: "too big" });
		expect(ops.update).not.toHaveBeenCalled();
	});
});
