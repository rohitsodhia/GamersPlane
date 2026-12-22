import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { DrawableDeck } from "#/queries/forums";
import { type Attachments, emptyAttachments } from "./-attachment-rows";
import { PostAttachmentsEditor } from "./-post-attachments";

const decks: DrawableDeck[] = [
	{ id: 1, label: "Omens", type: "tarot", remaining: 78 },
	{ id: 2, label: "Fate", type: "fate", remaining: 10 },
	{ id: 3, label: "Loot", type: "fate", remaining: 4 },
];

function Editor({ decks }: { decks: DrawableDeck[] }) {
	const [attachments, setAttachments] = useState<Attachments>(emptyAttachments);
	return (
		<>
			<PostAttachmentsEditor
				value={attachments}
				onChange={setAttachments}
				access={{ rolls: true, draws: true }}
				decks={decks}
				showErrors={false}
			/>
			<output data-testid="systems">
				{attachments.rolls.map((row) => row.system).join(",")}
			</output>
			<output data-testid="decks">
				{attachments.draws.map((row) => row.deckId).join(",")}
			</output>
		</>
	);
}

const deckPicker = () => screen.getByRole("button", { name: /Add new draw/ });

describe("PostAttachmentsEditor add bars", () => {
	it("adds rolls of the picked system and keeps it picked", async () => {
		const user = userEvent.setup();
		render(<Editor decks={[]} />);
		const add = screen.getByRole("button", { name: "Add roll" });

		await user.click(add);
		await user.click(screen.getByRole("button", { name: /Add new roll/ }));
		await user.click(screen.getByRole("option", { name: "Fate Dice" }));
		await user.click(add);
		await user.click(add);

		expect(screen.getByTestId("systems").textContent).toBe("basic,fate,fate");
	});

	it("drops a used deck from the picker and falls back to the first one left", async () => {
		const user = userEvent.setup();
		render(<Editor decks={decks} />);

		await user.click(deckPicker());
		await user.click(screen.getByRole("option", { name: "Fate (10 left)" }));
		await user.click(screen.getByRole("button", { name: "Add draw" }));

		expect(screen.getByTestId("decks").textContent).toBe("2");
		expect(deckPicker()).toHaveTextContent("Omens (78 left)");
		await user.click(deckPicker());
		expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
			"Omens (78 left)",
			"Loot (4 left)",
		]);
	});

	it("swaps the draw bar for a message once every deck is used", async () => {
		const user = userEvent.setup();
		render(<Editor decks={decks.slice(0, 1)} />);

		await user.click(screen.getByRole("button", { name: "Add draw" }));

		expect(screen.getByText("You've added a draw from every deck.")).toBeVisible();
		expect(screen.queryByRole("button", { name: "Add draw" })).not.toBeInTheDocument();
	});
});
