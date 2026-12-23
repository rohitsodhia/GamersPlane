import type { BasicDiceTerm } from "#/queries/dice";

/**
 * A term's die indexes in display order. An exploded die sorts by its chain's
 * total, and ties keep the order rolled in both directions.
 */
export function sortDice({
	rolls,
	sort,
}: Pick<BasicDiceTerm, "rolls" | "sort">): number[] {
	const dice = rolls.map((value, index) => ({
		index,
		total: Array.isArray(value) ? value.reduce((sum, n) => sum + n, 0) : value,
	}));
	if (sort) {
		const direction = sort === "desc" ? -1 : 1;
		dice.sort((a, b) => direction * (a.total - b.total));
	}
	return dice.map((die) => die.index);
}
