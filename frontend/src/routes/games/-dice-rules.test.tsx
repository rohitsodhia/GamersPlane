import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { type DiceRuleDraft, toDraft } from "#/components/dice/dice-rule-draft";
import { DiceRules } from "./-dice-rules";

afterEach(cleanup);

function Harness({ initial }: { initial: DiceRuleDraft[] }) {
	const [rules, setRules] = useState(initial);
	return (
		<DiceRules
			rules={rules}
			onChange={setRules}
			open
			onOpenChange={() => {}}
			showErrors={false}
		/>
	);
}

const threeRules = () =>
	["d4", "d6", "d8"].map((die) => toDraft({ die, face: "1" }, die));

// The testing library drops the space that opens the visually hidden span.
const button = (name: string) =>
	screen.getByRole<HTMLButtonElement>("button", {
		name: new RegExp(`^${name.replace(" rule", " ?rule")}$`),
	});

const dice = () =>
	screen
		.getAllByRole<HTMLInputElement>("textbox", { name: "Die" })
		.map((input) => input.value);

describe("DiceRules reordering", () => {
	it("disables moving past either end", () => {
		render(<Harness initial={threeRules()} />);

		expect(button("Move up rule 1").disabled).toBe(true);
		expect(button("Move down rule 1").disabled).toBe(false);
		expect(button("Move up rule 3").disabled).toBe(false);
		expect(button("Move down rule 3").disabled).toBe(true);
	});

	it("moves a rule, keeps focus on its button, and announces the position", async () => {
		const user = userEvent.setup();
		render(<Harness initial={threeRules()} />);

		await user.click(button("Move down rule 1"));

		expect(dice()).toEqual(["d6", "d4", "d8"]);
		expect(document.activeElement).toBe(button("Move down rule 2"));
		const status = screen.getByRole("status");
		expect(status.textContent).toBe("Rule moved to position 2 of 3");

		const first = status.firstChild;
		await user.click(button("Move up rule 3"));

		expect(status.textContent).toBe("Rule moved to position 2 of 3");
		expect(status.firstChild).not.toBe(first);
	});

	it.each([
		["Move down rule 2", "Move up rule 3", ["d4", "d8", "d6"]],
		["Move up rule 2", "Move down rule 1", ["d6", "d4", "d8"]],
	])(
		"focuses the other button when %s reaches an end",
		async (pressed, focused, order) => {
			const user = userEvent.setup();
			render(<Harness initial={threeRules()} />);

			await user.click(button(pressed));

			expect(dice()).toEqual(order);
			expect(document.activeElement).toBe(button(focused));
		},
	);

	it("doesn't show an untouched row's error when it moves to an end", async () => {
		const user = userEvent.setup();
		render(
			<Harness
				initial={[
					toDraft({ die: "d4", face: "1" }, "a"),
					toDraft({ die: "", face: "" }, "b"),
				]}
			/>,
		);

		await user.click(button("Move up rule 2"));

		expect(dice()).toEqual(["", "d4"]);
		expect(screen.queryByRole("alert")).toBeNull();
	});
});
