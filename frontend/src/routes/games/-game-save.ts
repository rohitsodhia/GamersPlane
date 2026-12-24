import type { DiceRule } from "#/components/dice/dice-rules";
import { ApiError, type ApiErrorItem } from "#/lib/api";
import type { GameAdvancedOptionsInput, GameBackgroundSettings } from "#/queries/game";

/** The background as staged in the game form; nothing here is sent until Save. */
export type BackgroundDraft = {
	file: File | null;
	removed: boolean;
	settings: GameBackgroundSettings;
};

/** Whether the game will have a background image once the draft is applied. */
export function imageWillExist(hasExistingImage: boolean, draft: BackgroundDraft) {
	return draft.file !== null || (hasExistingImage && !draft.removed);
}

/**
 * Background settings are only ever sent when an image will exist to apply them
 * to. Leaving `diceRules` out keeps the game's stored rules.
 */
export function advancedOptionsFor(
	hasExistingImage: boolean,
	draft: BackgroundDraft,
	diceRules?: DiceRule[],
): GameAdvancedOptionsInput | null {
	const background = imageWillExist(hasExistingImage, draft) ? draft.settings : null;
	if (diceRules) return { background, dice_rules: diceRules };
	return background ? { background } : null;
}

const DICE_RULE_FIELD = /^advanced_options\.dice_rules(?:\.(\d+))?(?:\.(\w+))?/;

export function isDiceRuleError({ field }: ApiErrorItem) {
	return DICE_RULE_FIELD.test(field ?? "");
}

export function apiErrorText({ field, detail }: ApiErrorItem): string {
	const match = DICE_RULE_FIELD.exec(field ?? "");
	if (!match) return detail;
	const [, index, key] = match;
	if (index === undefined) return `Dice rules: ${detail}`;
	const name = key ? ` (${key.replace("_", " ")})` : "";
	return `Dice rule ${Number(index) + 1}${name}: ${detail}`;
}

export function errorMessage(exception: unknown): string {
	if (exception instanceof ApiError) {
		return exception.errors.map(apiErrorText).join(" ");
	}
	return exception instanceof Error ? exception.message : "Something went wrong.";
}

type SaveOps = {
	create: (advanced: GameAdvancedOptionsInput | null) => Promise<{ id: number }>;
	update: (
		gameId: number,
		advanced: GameAdvancedOptionsInput | null,
	) => Promise<unknown>;
	upload: (gameId: number, file: File) => Promise<unknown>;
	remove: (gameId: number) => Promise<unknown>;
};

/**
 * Saves a game and its staged background in order. On edit, any failure throws
 * and the form shows it. On create the game exists once the first step succeeds,
 * so a later background failure is returned instead, letting the caller carry the
 * user on to the new game's edit page.
 */
export async function saveGameWithBackground({
	gameId,
	hasExistingImage,
	draft,
	diceRules = [],
	hadDiceRules = false,
	ops,
}: {
	gameId: number | undefined;
	hasExistingImage: boolean;
	draft: BackgroundDraft;
	diceRules?: DiceRule[];
	/** Whether the stored game has rules, so that removing them all is sent. */
	hadDiceRules?: boolean;
	ops: SaveOps;
}): Promise<{ id: number; backgroundError: string | null }> {
	const rules = diceRules.length > 0 || hadDiceRules ? diceRules : undefined;
	if (gameId !== undefined) {
		if (draft.file) await ops.upload(gameId, draft.file);
		else if (draft.removed && hasExistingImage) await ops.remove(gameId);
		await ops.update(gameId, advancedOptionsFor(hasExistingImage, draft, rules));
		return { id: gameId, backgroundError: null };
	}

	// There's no image to configure yet, but the rules don't wait on one.
	const { id } = await ops.create(
		advancedOptionsFor(false, { ...draft, file: null }, rules),
	);
	if (!draft.file) return { id, backgroundError: null };
	try {
		await ops.upload(id, draft.file);
		await ops.update(id, advancedOptionsFor(false, draft));
	} catch (exception) {
		return { id, backgroundError: errorMessage(exception) };
	}
	return { id, backgroundError: null };
}
