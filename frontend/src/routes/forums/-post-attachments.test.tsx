import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { DrawableDeck } from "#/queries/forums";
import { MAX_DRAWS_PER_POST, MAX_ROLLS_PER_POST } from "#/queries/posts";
import {
	type Attachments,
	emptyAttachments,
	newDrawRow,
	newRollRow,
} from "./-attachment-rows";
import { PostAttachmentsEditor } from "./-post-attachments";

const decks: DrawableDeck[] = [
	{ id: 1, label: "Omens", type: "tarot", remaining: 78 },
	{ id: 2, label: "Fate", type: "fate", remaining: 10 },
	{ id: 3, label: "Loot", type: "fate", remaining: 4 },
];

function Editor({
	decks,
	initial = emptyAttachments,
}: {
	decks: DrawableDeck[];
	initial?: Attachments;
}) {
	const [attachments, setAttachments] = useState(initial);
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
		await user.click(screen.getByRole("option", { name: "Fate" }));
		await user.click(screen.getByRole("button", { name: "Add draw" }));

		expect(screen.getByTestId("decks").textContent).toBe("2");
		expect(deckPicker()).toHaveTextContent("Omens");
		await user.click(deckPicker());
		expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
			"Omens",
			"Loot",
		]);
		await user.keyboard("{Escape}");

		await user.click(screen.getByRole("button", { name: "Add draw" }));
		await user.click(screen.getByRole("button", { name: "Add draw" }));
		expect(screen.queryByRole("button", { name: "Add draw" })).not.toBeInTheDocument();
	});

	it("disables both Add buttons once the post is full", () => {
		const full: Attachments = {
			rolls: Array.from({ length: MAX_ROLLS_PER_POST }, () => newRollRow()),
			// Decks outside the list, so there's still one to pick.
			draws: Array.from({ length: MAX_DRAWS_PER_POST }, (_, i) => newDrawRow(100 + i)),
		};
		render(<Editor decks={decks} initial={full} />);

		expect(screen.getByRole("button", { name: "Add roll" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Add draw" })).toBeDisabled();
	});
});
