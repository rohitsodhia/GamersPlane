import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { newRollRow } from "./-attachment-rows";
import { FfgDicePool } from "./-ffg-dice-pool";
import { PostAttachmentsEditor } from "./-post-attachments";

function Pool({ initial = "" }: { initial?: string }) {
	const [value, setValue] = useState(initial);
	return (
		<>
			<FfgDicePool id="pool" value={value} onChange={setValue} invalid={false} />
			<output data-testid="value">{value}</output>
		</>
	);
}

const value = () => screen.getByTestId("value").textContent;

describe("FfgDicePool", () => {
	it("adds dice in click order and keeps the popover open between adds", async () => {
		const user = userEvent.setup();
		render(<Pool />);
		await user.click(screen.getByRole("button", { name: "Add a die" }));
		await user.click(screen.getByRole("button", { name: "Ability" }));
		await user.click(screen.getByRole("button", { name: "Boost" }));
		expect(value()).toBe("ability,boost");
		expect(screen.getByRole("dialog")).toBeInTheDocument();
	});

	it("offers the seven dice in v1 order with their first letters", async () => {
		const user = userEvent.setup();
		render(<Pool />);
		await user.click(screen.getByRole("button", { name: "Add a die" }));
		const buttons = screen.getAllByRole("button", {
			name: /^(Ability|Proficiency|Boost|Difficulty|Challenge|Setback|Force)$/,
		});
		expect(
			buttons.map((button) => button.querySelector("[title]")?.getAttribute("title")),
		).toEqual([
			"Ability",
			"Proficiency",
			"Boost",
			"Difficulty",
			"Challenge",
			"Setback",
			"Force",
		]);
		expect(buttons.map((button) => button.textContent).join("")).toBe("APBDCSF");
	});

	it("closes the popover when the plus is pressed again", async () => {
		const user = userEvent.setup();
		render(<Pool />);
		const add = screen.getByRole("button", { name: "Add a die" });
		await user.click(add);
		expect(screen.getByRole("dialog")).toBeInTheDocument();
		await user.click(add);
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("upgrades Ability to Proficiency and Difficulty to Challenge", async () => {
		const user = userEvent.setup();
		render(<Pool initial="ability,difficulty,boost" />);
		await user.click(screen.getByRole("button", { name: /^Ability/ }));
		expect(value()).toBe("proficiency,difficulty,boost");
		await user.click(screen.getByRole("button", { name: /^Difficulty/ }));
		expect(value()).toBe("proficiency,challenge,boost");
	});

	it.each(["proficiency", "challenge", "boost"])(
		"removes %s when clicked",
		async (die) => {
			const user = userEvent.setup();
			render(<Pool initial={`ability,${die}`} />);
			await user.click(
				screen.getByRole("button", { name: new RegExp(`^${die}`, "i") }),
			);
			expect(value()).toBe("ability");
		},
	);

	it("clears the pool", async () => {
		const user = userEvent.setup();
		render(<Pool initial="ability,boost" />);
		await user.click(screen.getByRole("button", { name: "Clear" }));
		expect(value()).toBe("");
		expect(screen.getByText("Add dice with +")).toBeInTheDocument();
	});
});

describe("roll row with the FFG system", () => {
	it("shows the pool instead of a text field and asks for a die when empty", () => {
		render(
			<PostAttachmentsEditor
				value={{ rolls: [newRollRow("starwarsffg")], draws: [] }}
				onChange={() => {}}
				access={{ rolls: true, draws: false }}
				decks={[]}
				showErrors
			/>,
		);
		expect(screen.getByRole("group", { name: "Dice pool" })).toBeInTheDocument();
		expect(screen.queryByRole("textbox", { name: "Roll" })).not.toBeInTheDocument();
		expect(screen.getByText("Add at least one die.")).toBeInTheDocument();
	});
});
