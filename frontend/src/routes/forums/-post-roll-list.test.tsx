import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PostRollList } from "./-post-roll-list";

describe("PostRollList", () => {
	it("applies the game's dice rules using each roll's reason", () => {
		const roll = (id: number, reason: string) => ({
			id,
			type: "basic" as const,
			reason,
			input: "1d20",
			options: {},
			result: {
				total: 20,
				groups: [
					{
						expression: "1d20",
						modifier: 0,
						total: 20,
						terms: [
							{
								count: 1,
								sides: 20,
								sign: 1,
								advantage: null,
								explode: false,
								reroll: null,
								keep_high: null,
								keep_count: null,
								success: null,
								rolls: [20],
								rerolled: [[]],
								dropped: [],
								hits: [],
								successes: null,
								subtotal: 20,
							},
						],
					},
				],
			},
			summary: null,
			hide_reason: false,
			hide_dice: false,
			hide_result: false,
		});

		const { container } = render(
			<PostRollList
				rolls={[roll(1, "Location"), roll(2, "Attack")]}
				diceRules={[
					{
						die: "d20",
						face: "20",
						style: null,
						reason: "location",
						append_text: "Head",
						replace_text: null,
						hide_total: false,
					},
				]}
			/>,
		);

		const [location, attack] = container.querySelectorAll("li");
		expect(location).toHaveTextContent("20 Head");
		expect(attack).not.toHaveTextContent("Head");
	});
});
