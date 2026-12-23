import { describe, expect, it } from "vitest";
import { sortDice } from "./sort-dice";

describe("sortDice", () => {
	it("orders by chain totals, high to low, keeping tied dice as rolled", () => {
		expect(sortDice({ rolls: [3, [6, 1], 7, 3], sort: "desc" })).toEqual([1, 2, 0, 3]);
	});
});
