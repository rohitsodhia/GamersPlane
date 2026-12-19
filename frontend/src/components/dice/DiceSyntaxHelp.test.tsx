import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DICE_SYNTAX } from "#/lib/dice-syntax";
import { DiceSyntaxHelp } from "./DiceSyntaxHelp";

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
