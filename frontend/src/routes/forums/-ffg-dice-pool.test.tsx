import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { type Attachments, newRollRow } from "./-attachment-rows";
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

function Editor({ initial }: { initial: Attachments }) {
	const [attachments, setAttachments] = useState(initial);
	return (
		<>
			<PostAttachmentsEditor
				value={attachments}
				onChange={setAttachments}
				access={{ rolls: true, draws: false }}
				decks={[]}
				showErrors
			/>
			<output data-testid="roll">{attachments.rolls[0]?.roll}</output>
		</>
	);
}

describe("roll row with the FFG system", () => {
	it("shows the pool instead of a text field and asks for a die when empty", () => {
		const row = { ...newRollRow(), system: "starwarsffg" as const };
		render(<Editor initial={{ rolls: [row], draws: [] }} />);
		expect(screen.getByRole("group", { name: "Dice pool" })).toBeInTheDocument();
		expect(screen.queryByRole("textbox", { name: "Roll" })).not.toBeInTheDocument();
		expect(screen.getByText("Add at least one die.")).toBeInTheDocument();
	});

	it("keeps the roll when switching between non-FFG systems", async () => {
		const user = userEvent.setup();
		const row = { ...newRollRow(), roll: "2d6" };
		render(<Editor initial={{ rolls: [row], draws: [] }} />);
		await user.click(
			screen.getByRole("button", { name: /Basic Dice|Fate Dice|Star Wars FFG/ }),
		);
		await user.click(screen.getByRole("option", { name: "Fate Dice" }));
		expect(screen.getByTestId("roll")).toHaveTextContent("2d6");
	});

	it("clears the roll when the system changes to or from FFG", async () => {
		const user = userEvent.setup();
		const row = { ...newRollRow(), roll: "2d6" };
		render(<Editor initial={{ rolls: [row], draws: [] }} />);
		await user.click(
			screen.getByRole("button", { name: /Basic Dice|Fate Dice|Star Wars FFG/ }),
		);
		await user.click(screen.getByRole("option", { name: "Star Wars FFG" }));
		expect(screen.getByTestId("roll")).toHaveTextContent("");

		await user.click(screen.getByRole("button", { name: "Add a die" }));
		await user.click(screen.getByRole("button", { name: "Boost" }));
		expect(screen.getByTestId("roll")).toHaveTextContent("boost");

		await user.keyboard("{Escape}");
		await user.click(
			screen.getByRole("button", { name: /Basic Dice|Fate Dice|Star Wars FFG/ }),
		);
		await user.click(screen.getByRole("option", { name: "Basic Dice" }));
		expect(screen.getByTestId("roll")).toHaveTextContent("");
	});
});
