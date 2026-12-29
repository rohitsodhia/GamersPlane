import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { GridItem } from "../-components/types";
import { ItemsEditor } from "./ItemsEditor";

const ITEMS: GridItem[] = [
	{ key: "str", label: "Strength" },
	{ key: "dex", label: "Dexterity" },
];

function Harness() {
	const [items, setItems] = useState(ITEMS);
	return (
		<>
			{/* What a save does: the same rows, now with server ids. */}
			<button
				type="button"
				onClick={() =>
					setItems(items.map((item) => ({ ...item, id: `id-${item.key}` })))
				}
			>
				save
			</button>
			<ItemsEditor items={items} onChange={setItems} />
		</>
	);
}

const box = (name: string) => screen.getByRole("textbox", { name });

describe("item row identity", () => {
	it("keeps focus in the key box when Enter renames a row with no id", async () => {
		const user = userEvent.setup();
		render(<Harness />);
		const key = box("Row 1 key");

		await user.clear(key);
		await user.type(key, "might{Enter}");

		expect(box("Row 1 key")).toHaveValue("might");
		expect(box("Row 1 key")).toHaveFocus();
	});

	it("keeps a row's inputs when it moves, and when a save then mints ids", async () => {
		const user = userEvent.setup();
		render(<Harness />);
		const strength = box("Row 1 label");

		await user.click(screen.getByRole("button", { name: "Move row 1 down" }));
		expect(box("Row 2 label")).toBe(strength);

		await user.click(screen.getByRole("button", { name: "save" }));
		expect(box("Row 2 label")).toBe(strength);
	});
});

describe("focus after a list button", () => {
	const button = (name: string) => screen.getByRole("button", { name });

	it("goes to the row's other Move button when a move reaches an end", async () => {
		const user = userEvent.setup();
		render(<Harness />);

		await user.click(button("Move row 1 down"));
		expect(button("Move row 2 up")).toHaveFocus();

		await user.keyboard("{Enter}");
		expect(button("Move row 1 down")).toHaveFocus();

		await user.click(button("Add row"));
		await user.click(button("Move row 1 down"));
		expect(button("Move row 2 down")).toHaveFocus();
	});

	it("goes to the next row's Remove, else the previous one's, else Add", async () => {
		const user = userEvent.setup();
		render(<Harness />);
		await user.click(button("Add row"));

		await user.click(button("Remove row 2"));
		expect(button("Remove row 2")).toHaveFocus();

		await user.click(button("Remove row 2"));
		expect(button("Remove row 1")).toHaveFocus();

		await user.click(button("Remove row 1"));
		expect(button("Add row")).toHaveFocus();
	});
});

describe("a rejected key", () => {
	const rejectFirstKey = async () => {
		const user = userEvent.setup();
		render(<Harness />);
		await user.clear(box("Row 1 key"));
		await user.type(box("Row 1 key"), "dex{Enter}");
		return user;
	};
	const click = (user: ReturnType<typeof userEvent.setup>, name: string) =>
		user.click(screen.getByRole("button", { name }));
	const expectRejected = (row: number) => {
		expect(box(`Row ${row} key`)).toHaveValue("dex");
		expect(box(`Row ${row} key`)).toHaveAccessibleDescription(
			'"dex" is already used by another row.',
		);
		expect(screen.getAllByRole("alert")).toHaveLength(1);
	};

	it("survives an added row, follows its row on a move, and goes with its row", async () => {
		const user = await rejectFirstKey();

		await click(user, "Add row");
		expectRejected(1);

		await click(user, "Move row 1 down");
		expectRejected(2);

		await click(user, "Remove row 2");
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		expect(box("Row 1 key")).toHaveValue("dex");
	});
});
