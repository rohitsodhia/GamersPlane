import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BasicDiceTerm, BasicRollResult, TorRollResult } from "#/queries/dice";
import type { DiceRule } from "./dice-rules";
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
	showResult({ total, groups: [{ expression, terms, modifier: 0, total }] });

const showResult = (result: BasicRollResult) =>
	render(<RollResultDisplay system="basic" result={result} />);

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

		expect(container).toHaveTextContent("Successes = 2");
		expect(container.querySelector("br")?.nextSibling).toHaveTextContent("Successes =");
		expect(container).not.toHaveTextContent("2 successes");
		expect(container.textContent?.match(/\(success\)/g)).toHaveLength(2);
	});

	it("keeps the per-term count and the total when a modifier is added", () => {
		const { container } = showResult({
			total: 3,
			groups: [
				{
					expression: "2d10>=8+2",
					terms: [
						term({
							count: 2,
							rolls: [9, 3],
							rerolled: [[], []],
							hits: [0],
							successes: 1,
							subtotal: 1,
						}),
					],
					modifier: 2,
					total: 3,
				},
			],
		});

		expect(container).toHaveTextContent("= 1 success + 2 = 3");
		expect(container).not.toHaveTextContent("1 successes");
	});

	it("counts successes per term when a roll has more than one", () => {
		const hits = term({
			count: 2,
			rolls: [9, 8],
			rerolled: [[], []],
			hits: [0, 1],
			successes: 2,
			subtotal: 2,
		});
		const { container } = show("2d10>=8+2d10>=8", 4, hits, hits);

		expect(container).toHaveTextContent("= 2 successes +");
		expect(container).toHaveTextContent("= 4");
		expect(container).not.toHaveTextContent("Successes =");
	});

	it("keeps the total for a subtracted success term", () => {
		const { container } = show(
			"-1d10>=8",
			-1,
			term({ sign: -1, rolls: [9], rerolled: [[]], hits: [0], successes: 1 }),
		);

		expect(container).toHaveTextContent("= 1 success = -1");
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

	it("brackets an explosion chain and tells screen readers it exploded", () => {
		const { container } = show(
			"3d6!",
			19,
			term({ count: 3, rolls: [3, 2, [6, 6, 2]], subtotal: 19 }),
		);

		expect(container).toHaveTextContent("(3, 2, exploded: [6, 6, 2]) = 19");
	});

	it("marks each succeeding die inside an explosion chain, not the chain", () => {
		const { container } = show(
			"2d6!>=5",
			2,
			term({
				count: 2,
				explode: true,
				rolls: [[6, 2, 6], 3],
				rerolled: [[], []],
				hits: [0],
				chain_hits: [[0, 2], []],
				successes: 2,
				subtotal: 2,
			}),
		);

		expect(container).toHaveTextContent(
			"(exploded: [6✓ (success), 2, 6✓ (success)], 3)",
		);
		const marked = [...container.querySelectorAll('[class*="hit"]')];
		expect(marked.map((element) => element.firstChild?.textContent)).toEqual([
			"6",
			"6",
		]);
	});

	it("sorts the dice and keeps each die's marks with it", () => {
		const { container } = show(
			"4d10!r1dl1>=8s",
			2,
			term({
				count: 4,
				sides: 10,
				sort: "asc",
				rolls: [9, [10, 3], 4, 5],
				rerolled: [[], [], [], [1]],
				dropped: [2],
				hits: [0, 1],
				successes: 2,
				subtotal: 2,
			}),
		);

		expect(container).toHaveTextContent(
			"(4, 1 (rerolled) 5, 9✓ (success), exploded: [10, 3]✓ (success))",
		);
		expect(screen.getByText("4").className).toContain("dropped");
		expect(screen.getByText("exploded:").parentElement?.className).toContain("hit");
	});

	it("shows zero successes", () => {
		const { container } = show(
			"2d10>=8",
			0,
			term({ count: 2, rolls: [3, 1], rerolled: [[], []], successes: 0 }),
		);

		expect(container).toHaveTextContent("Successes = 0");
		expect(container).not.toHaveTextContent("(success)");
	});

	it("shows a subtracted term and a signed modifier before the group total", () => {
		const { container } = showResult({
			total: 3,
			groups: [
				{
					expression: "1d20-1d4+2",
					terms: [
						term({ sides: 20, rolls: [8], rerolled: [[]], subtotal: 8 }),
						term({ sides: 4, sign: -1, rolls: [3], rerolled: [[]], subtotal: -3 }),
					],
					modifier: 2,
					total: 7,
				},
			],
		});

		expect(container).toHaveTextContent("(8) - (3) + 2 = 7");
	});

	it("prefixes each group with its expression and doesn't add them together", () => {
		const { container } = showResult({
			total: 9,
			groups: [
				{
					expression: "1d6",
					terms: [term({ rolls: [4], rerolled: [[]], subtotal: 4 })],
					modifier: 0,
					total: 4,
				},
				{
					expression: "1d8",
					terms: [term({ sides: 8, rolls: [5], rerolled: [[]], subtotal: 5 })],
					modifier: 0,
					total: 5,
				},
			],
		});

		expect(container).toHaveTextContent("1d6: (4) = 4");
		expect(container).toHaveTextContent("1d8: (5) = 5");
		expect(container).not.toHaveTextContent("Total");
	});

	it("puts each group's own outcome after its total, and none without a target", () => {
		const d20 = (roll: number) =>
			term({ sides: 20, rolls: [roll], rerolled: [[]], subtotal: roll });
		const { container } = showResult({
			total: 36,
			groups: [
				{
					expression: "1d20+5 vs 15",
					terms: [d20(13)],
					modifier: 5,
					total: 18,
					target: 15,
				},
				{
					expression: "1d20 vs 12",
					terms: [d20(9)],
					modifier: 0,
					total: 9,
					target: 12,
				},
				{ expression: "1d20", terms: [d20(9)], modifier: 0, total: 9 },
				{
					expression: "2d10>=7 vs 3",
					terms: [
						term({
							count: 2,
							sides: 10,
							rolls: [9, 8],
							rerolled: [[], []],
							hits: [0, 1],
							successes: 2,
							subtotal: 2,
						}),
					],
					modifier: 0,
					total: 2,
					target: 3,
				},
			],
		});

		const [beaten, missed, untargeted, counted] =
			container.querySelectorAll("p:not([class])");
		expect(beaten).toHaveTextContent(/= 18 · Success$/);
		expect(missed).toHaveTextContent(/= 9 · Failed$/);
		expect(untargeted).toHaveTextContent(/= 9$/);
		expect(counted).toHaveTextContent(/Successes = 2 · Failed$/);
		expect(screen.getByText("Success").className).toContain("outcome-green");
		expect(screen.getAllByText("Failed")[0]?.className).toContain("outcome-red");
	});
});

describe("basic roll display with dice rules", () => {
	const rule = (overrides: Partial<DiceRule>): DiceRule => ({
		die: "d6",
		face: "6",
		style: null,
		reason: null,
		append_text: null,
		replace_text: null,
		hide_total: false,
		...overrides,
	});
	const showRuled = (rules: DiceRule[], groups: BasicRollResult["groups"]) =>
		render(
			<RollResultDisplay system="basic" result={{ total: 0, groups }} rules={rules} />,
		);
	const group = (
		total: number,
		dice: Partial<BasicDiceTerm>,
		extra: Partial<BasicRollResult["groups"][number]> = {},
	) => ({
		expression: "d6",
		terms: [term({ rerolled: [], ...dice })],
		modifier: 0,
		total,
		...extra,
	});

	it("skips dropped dice and the values a reroll replaced", () => {
		const { container } = showRuled(
			[rule({ append_text: "Head" })],
			[
				group(9, {
					rolls: [6, 3, 6],
					rerolled: [[], [6], []],
					dropped: [0],
				}),
			],
		);

		expect(container).toHaveTextContent("(6, 6 (rerolled) 3, 6 Head) = 9");
	});

	it("checks every die of an exploded chain", () => {
		const { container } = showRuled(
			[rule({ append_text: "Head" })],
			[group(14, { rolls: [[6, 6, 2]], rerolled: [[]], explode: true })],
		);

		expect(container).toHaveTextContent("[6 Head, 6 Head, 2]) = 14");
	});

	it("shows the replacement in place of the number but keeps the number available", () => {
		showRuled(
			[rule({ replace_text: "Boom", style: "fail bold underline invert" })],
			[group(6, { rolls: [6], rerolled: [[]] })],
		);

		const die = screen.getByTitle("6");
		expect(die).toHaveTextContent(/^Boom \(rolled 6\)$/);
		expect(screen.getByText("(rolled 6)").className).toContain("visually-hidden");
		for (const name of ["fail", "bold", "underline", "invert"]) {
			expect(die.className).toContain(`rule-${name}`);
		}
	});

	it("colors a success-target hit and its check mark with the rule's color", () => {
		showRuled(
			[rule({ style: "info" })],
			[group(1, { rolls: [6], rerolled: [[]], hits: [0], successes: 1 })],
		);

		const die = screen.getByText("6");
		expect(die.parentElement?.className).toContain("rule-info");
		expect(die.parentElement).toHaveTextContent("6\u2713");
	});

	it("colors a successful chain link with the rule's color", () => {
		showRuled(
			[rule({ style: "info" })],
			[
				group(1, {
					rolls: [[6, 2]],
					rerolled: [[]],
					explode: true,
					hits: [0],
					chain_hits: [[0]],
					successes: 1,
				}),
			],
		);

		expect(screen.getByText("6").parentElement?.className).toContain("rule-info");
	});

	it("hides only the matched group's total, keeping success counts and vs outcomes", () => {
		const { container } = showRuled(
			[rule({ hide_total: true })],
			[
				group(8, { rolls: [6] }, { modifier: 2 }),
				group(5, { rolls: [5] }),
				group(1, { rolls: [6], hits: [0], successes: 1 }),
				group(6, { rolls: [6] }, { target: 4 }),
			],
		);

		const [matched, unmatched, counted, versus] =
			container.querySelectorAll("p:not([class])");
		expect(matched).toHaveTextContent(/\(6\) \+ 2$/);
		expect(unmatched).toHaveTextContent(/= 5$/);
		expect(counted).toHaveTextContent(/Successes = 1$/);
		expect(versus).toHaveTextContent(/\(6\) · Success$/);
	});
});

describe("PbtA roll display", () => {
	it("strikes through only the dropped die and says so to screen readers", () => {
		const { container } = render(
			<RollResultDisplay
				system="pbta"
				result={{
					rolls: [5, 5, 2],
					dropped_index: 1,
					modifier: -1,
					advanced: false,
					total: 6,
				}}
			/>,
		);

		const [kept, dropped] = screen.getAllByText("5");
		expect(dropped?.className).toContain("dropped");
		expect(kept?.className ?? "").not.toContain("dropped");
		expect(container).toHaveTextContent("[ 5, 5 (dropped), 2 ] - 1 = 6");
	});

	it("marks an advanced move and names its 12+ result", () => {
		const { container } = render(
			<RollResultDisplay
				system="pbta"
				result={{
					rolls: [6, 6],
					dropped_index: null,
					modifier: 0,
					advanced: true,
					total: 12,
				}}
			/>,
		);

		expect(screen.getByText("Critical hit").className).toContain("outcome-green");
		expect(container).toHaveTextContent("[ 6, 6 ] (A)(advanced move) = 12");
	});
});

describe("The One Ring roll display", () => {
	const showTor = (overrides: Partial<TorRollResult>) =>
		render(
			<RollResultDisplay
				system="tor"
				result={{
					adversary: false,
					miserable: false,
					weary: false,
					feat_rolls: [7],
					kept_index: 0,
					rolls: [],
					target_number: null,
					total: 7,
					...overrides,
				}}
			/>,
		);
	const die = (name: string) => screen.getByRole("img", { name });

	it("marks the Feat die that wasn't kept as discarded", () => {
		showTor({ feat_rolls: [11, 4], kept_index: 1 });

		expect(die("Eye of Sauron, discarded")).toHaveTextContent("drop");
		expect(die("Feat die 4")).not.toHaveTextContent("drop");
	});

	it("zeroes Success dice showing 1 to 3 only when weary", () => {
		const { unmount } = showTor({ weary: true, rolls: [3, 4] });
		expect(die("Success die 3, counts as zero")).toBeInTheDocument();
		expect(die("Success die 4")).toBeInTheDocument();
		unmount();

		showTor({ rolls: [3] });
		expect(die("Success die 3")).toBeInTheDocument();
	});

	it("leads with the outcome when there is one, then the total and count of sixes", () => {
		const { container, unmount } = showTor({
			target_number: 14,
			total: 17,
			rolls: [6, 4],
		});
		expect(container.querySelector("p")).toHaveTextContent(
			/^Great success · Total 17 · 1 Success$/,
		);
		unmount();

		const open = showTor({ total: 9, rolls: [6, 2, 6] });
		expect(open.container.querySelector("p")).toHaveTextContent(
			/^Total 9 · 2 Successes$/,
		);
	});

	it("names the rune and the Success icon", () => {
		showTor({ feat_rolls: [12], rolls: [6] });

		expect(die("Gandalf rune")).toBeInTheDocument();
		expect(die("Success die 6, one Success icon")).toBeInTheDocument();
	});

	it("derives the outcome from the kept Feat die, not the first one", () => {
		const { container } = showTor({ feat_rolls: [4, 12], kept_index: 1 });

		expect(container.querySelector("p")).toHaveTextContent(/^Automatic success$/);
	});
});
