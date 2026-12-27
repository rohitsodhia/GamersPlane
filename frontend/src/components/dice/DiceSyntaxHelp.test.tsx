import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DICE_SYNTAX } from "#/lib/dice-syntax";
import { diceError } from "#/routes/characters/sheet-templates/-components/roll";
import { DiceSyntaxHelp } from "./DiceSyntaxHelp";

describe("DICE_SYNTAX", () => {
	it.each(
		DICE_SYNTAX.flatMap((entry) =>
			entry.example.split(", ").map((example) => [entry.token, example]),
		),
	)("the %s example %s is a roll the parser accepts", (_token, example) => {
		expect(diceError(example as string)).toBeNull();
	});
});

describe("DiceSyntaxHelp", () => {
	it("opens a dialog listing every token, and closes on a second press", async () => {
		const user = userEvent.setup();
		render(<DiceSyntaxHelp />);
		const trigger = screen.getByRole("button", { name: "Dice syntax help" });

		await user.click(trigger);
		const dialog = screen.getByRole("dialog", { name: "Dice syntax" });
		for (const entry of DICE_SYNTAX) {
			expect(dialog).toHaveTextContent(entry.token);
			expect(dialog).toHaveTextContent(entry.example);
		}

		await user.click(trigger);
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});
});
