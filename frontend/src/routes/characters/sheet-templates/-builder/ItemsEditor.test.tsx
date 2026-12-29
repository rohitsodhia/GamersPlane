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
