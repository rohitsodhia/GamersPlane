import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Select } from "./Select";

const items = [
	{ value: "basic", label: "Basic Dice" },
	{ value: "fate", label: "Fate Dice" },
];

describe("Select accessibility", () => {
	it.each([
		["aria-label", { ariaLabel: "Dice system" }],
		["aria-labelledby", { ariaLabelledBy: "dice-system-label" }],
	])("names the trigger and listbox using %s", async (_label, labelProps) => {
		const onChange = vi.fn();
		render(
			<>
				<label id="dice-system-label" htmlFor="dice-system">
					Dice system
				</label>
				<Select
					id="dice-system"
					name="roll_system"
					items={items}
					getId={(item) => item.value}
					getLabel={(item) => item.label}
					selectedId="basic"
					onChange={onChange}
					{...labelProps}
				/>
			</>,
		);

		const trigger = screen.getByRole("button", { name: /dice system/i });
		expect(trigger).toHaveTextContent("Basic Dice");
		await userEvent.click(screen.getByText("Dice system"));
		expect(trigger).toHaveFocus();
		await userEvent.click(trigger);
		expect(screen.getByRole("listbox", { name: /dice system/i })).toBeInTheDocument();
		await userEvent.click(screen.getByRole("option", { name: "Fate Dice" }));
		expect(onChange).toHaveBeenCalledWith("fate");
	});
});
