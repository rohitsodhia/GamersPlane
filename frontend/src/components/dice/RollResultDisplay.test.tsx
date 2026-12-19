import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BasicDiceTerm, BasicRollResult } from "#/queries/dice";
import RollResultDisplay from "./RollResultDisplay";

const term = (overrides: Partial<BasicDiceTerm>): BasicDiceTerm => ({
	count: 1,
	sides: 6,
	sign: 1,
	advantage: null,
	explode: false,
	reroll: null,
	keep_high: null,
	keep_count: null,
	success: null,
	rolls: [],
	rerolled: [],
	dropped: [],
	hits: [],
	successes: null,
	subtotal: 0,
	...overrides,
});

const show = (expression: string, total: number, ...terms: BasicDiceTerm[]) =>
	render(
		<RollResultDisplay
			system="basic"
			result={
				{
					total,
					groups: [{ expression, terms, modifier: 0, total }],
				} satisfies BasicRollResult
			}
		/>,
	);

describe("basic roll display", () => {
	it("strikes through values a reroll replaced and says so to screen readers", () => {
		const { container } = show(
			"2d6r1",
			7,
			term({ count: 2, rolls: [4, 3], rerolled: [[1], []], subtotal: 7 }),
		);

		const replaced = screen.getByText("1");
		expect(replaced.className).toContain("replaced");
		expect(container).toHaveTextContent("(rerolled)");
	});

	it("marks the dice that met a success target and totals the successes", () => {
		const { container } = show(
			"4d10>=8",
			2,
			term({
				count: 4,
				sides: 10,
				rolls: [9, 3, 8, 1],
				rerolled: [[], [], [], []],
				hits: [0, 2],
				successes: 2,
				subtotal: 2,
			}),
		);

		expect(container).toHaveTextContent("= 2 successes");
		expect(container.textContent?.match(/\(success\)/g)).toHaveLength(2);
	});

	it("uses the singular for one success", () => {
		const { container } = show(
			"2d10>=8",
			1,
			term({ count: 2, rolls: [9, 3], rerolled: [[], []], hits: [0], successes: 1 }),
		);

		expect(container).toHaveTextContent("= 1 success");
		expect(container).not.toHaveTextContent("1 successes");
	});

	it("labels an advantage term instead of showing it as 2d20", () => {
		const { container } = show(
			"d20adv",
			15,
			term({
				count: 2,
				sides: 20,
				advantage: "adv",
				keep_high: true,
				keep_count: 1,
				rolls: [7, 15],
				rerolled: [[], []],
				dropped: [0],
				subtotal: 15,
			}),
		);

		expect(container).toHaveTextContent("d20 adv (7, 15)");
		expect(screen.getByText("7").className).toContain("dropped");
	});
});
