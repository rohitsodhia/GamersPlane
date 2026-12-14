import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SheetSchema } from "../-components/types";
import { Inspector } from "./Inspector";
import type { NodePath } from "./paths";

const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

function setup(schema: SheetSchema, selection: NodePath) {
	const onSetKey = vi.fn();
	const onOpenCode = vi.fn();
	render(
		<Inspector
			schema={schema}
			selection={selection}
			onSetKey={onSetKey}
			onOpenCode={onOpenCode}
		/>,
	);
	return { onSetKey, onOpenCode, user: userEvent.setup() };
}

const HEADER = layout({ type: "header", text: "Stats" });
const FIRST: NodePath = ["elements", 0];

describe("text fields", () => {
	it("commit on blur, and on Enter, under a descriptive name", async () => {
		const { onSetKey, user } = setup(HEADER, FIRST);
		const field = screen.getByLabelText("Text");
		expect(field).toHaveAttribute("name", "builder_header_text");

		await user.clear(field);
		await user.type(field, "Skills");
		expect(onSetKey).not.toHaveBeenCalled();
		await user.tab();
		expect(onSetKey).toHaveBeenLastCalledWith("text", "Skills");

		await user.clear(field);
		await user.type(field, "Gear{Enter}");
		expect(onSetKey).toHaveBeenLastCalledWith("text", "Gear");
	});

	it("rejects an empty required field with a visible error", async () => {
		const { onSetKey, user } = setup(HEADER, FIRST);

		await user.clear(screen.getByLabelText("Text"));
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent("Text is required.");
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("drops an optional key when emptied", async () => {
		const { onSetKey, user } = setup(
			layout({ type: "header", text: "Stats", class: "big" }),
			FIRST,
		);

		await user.clear(screen.getByLabelText("CSS classes"));
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("class", undefined);
	});

	it("commits numbers as numbers", async () => {
		const { onSetKey, user } = setup(layout({ type: "section", content: [] }), FIRST);

		await user.type(screen.getByLabelText("Grow"), "2");
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("grow", 2);
	});
});

describe("section sizing fields", () => {
	const section = layout({ type: "section", content: [] });

	it("commits a valid width, and says it only matters inside a Row", async () => {
		const { onSetKey, user } = setup(section, FIRST);
		expect(
			screen.getAllByText("Only used when this block sits inside a Row."),
		).toHaveLength(2);

		await user.type(screen.getByLabelText("Width"), "12rem");
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("width", "12rem");
	});

	it.each([
		["Width", "50%", "Width must be a non-negative px, rem, or em length"],
		["Grow", "-1", "Grow must be a non-negative number."],
	])("rejects an invalid %s (%s) with a visible error", async (label, value, message) => {
		const { onSetKey, user } = setup(section, FIRST);

		await user.type(screen.getByLabelText(label), value);
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent(message);
		expect(onSetKey).not.toHaveBeenCalled();
	});
});

describe("name", () => {
	const named = layout({
		type: "section",
		content: [
			{ type: "input", name: "str" },
			{ type: "input", name: "dex" },
		],
	});
	const DEX: NodePath = ["elements", 0, "content", 1];

	it("is refused when another field in scope has it, and warns that references aren't rewritten", async () => {
		const { onSetKey, user } = setup(named, DEX);
		expect(
			screen.getByText(/references to the old name aren't updated yet/i),
		).toBeInTheDocument();

		const field = screen.getByLabelText("Name");
		await user.clear(field);
		await user.type(field, "str");
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent('"str" is already used');
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("is accepted when free, including keeping its own name", async () => {
		const { onSetKey, user } = setup(named, DEX);
		const field = screen.getByLabelText("Name");

		await user.click(field);
		await user.tab();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();

		await user.clear(field);
		await user.type(field, "con");
		await user.tab();
		expect(onSetKey).toHaveBeenLastCalledWith("name", "con");
	});
});

describe("other field kinds", () => {
	it("commits an enum choice immediately", async () => {
		const { onSetKey, user } = setup(layout({ type: "section", content: [] }), FIRST);

		await user.click(screen.getByRole("button", { name: /Direction/ }));
		await user.click(await screen.findByRole("option", { name: "horizontal" }));

		expect(onSetKey).toHaveBeenCalledWith("orient_children", "horizontal");
	});

	it("commits a boolean immediately, as the default's opposite", async () => {
		const { onSetKey, user } = setup(HEADER, FIRST);

		await user.click(screen.getByLabelText("Header bar"));

		expect(onSetKey).toHaveBeenCalledWith("headerbar", false);
	});

	it("edits a list one option per line, dropping blank lines", async () => {
		const { onSetKey, user } = setup(
			layout({ type: "select", name: "class", values: ["Fighter", "Mage"] }),
			FIRST,
		);
		const field = screen.getByLabelText("Options (one per line)");
		expect(field).toHaveValue("Fighter\nMage");

		await user.clear(field);
		await user.type(field, "Rogue{Enter}{Enter}Cleric");
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("values", ["Rogue", "Cleric"]);
	});
});

describe("compact grid items", () => {
	const ITEMS = [
		{ id: "aaaaaaaa", key: "str", label: "Strength" },
		{ id: "bbbbbbbb", key: "dex", label: "Dexterity" },
	];
	const grid = (items: unknown = ITEMS) =>
		layout({ type: "grid", name: "stats", items, row: [{ type: "input", name: "v" }] });
	const row = (n: number, field: "label" | "key") =>
		screen.getByRole("textbox", { name: `Row ${n} ${field}` });

	it("lists one row per item in place of the Code-tab note", () => {
		setup(grid(), FIRST);

		expect(row(1, "label")).toHaveValue("Strength");
		expect(row(1, "key")).toHaveValue("str");
		expect(row(2, "label")).toHaveValue("Dexterity");
		expect(row(1, "label")).toHaveAttribute("name", "grid_item_label_0");
		expect(screen.queryByText(/Set in the Code tab/)).not.toBeInTheDocument();
	});

	it("adds a row whose label and key are unused", async () => {
		const { onSetKey, user } = setup(
			grid([
				{ key: "item_3", label: "A" },
				{ key: "b", label: "B" },
			]),
			FIRST,
		);

		await user.click(screen.getByRole("button", { name: "Add row" }));

		expect(onSetKey).toHaveBeenCalledWith("items", [
			{ key: "item_3", label: "A" },
			{ key: "b", label: "B" },
			{ key: "item_2", label: "Item 3" },
		]);
	});

	it("commits a label on blur and leaves the key and id alone", async () => {
		const { onSetKey, user } = setup(grid(), FIRST);

		await user.clear(row(1, "label"));
		await user.type(row(1, "label"), "Might");
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("items", [
			{ id: "aaaaaaaa", key: "str", label: "Might" },
			ITEMS[1],
		]);
	});

	it("doesn't commit a label that didn't change", async () => {
		const { onSetKey, user } = setup(grid(), FIRST);

		await user.click(row(1, "label"));
		await user.tab();

		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("rejects an empty label", async () => {
		const { onSetKey, user } = setup(grid(), FIRST);

		await user.clear(row(1, "label"));
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent("Label is required.");
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("commits a valid key edit and warns that references aren't updated", async () => {
		const { onSetKey, user } = setup(grid(), FIRST);
		expect(screen.getByText(/references to the old key aren't updated/i)).toBeVisible();

		await user.clear(row(2, "key"));
		await user.type(row(2, "key"), "agility{Enter}");

		expect(onSetKey).toHaveBeenCalledWith("items", [
			ITEMS[0],
			{ id: "bbbbbbbb", key: "agility", label: "Dexterity" },
		]);
	});

	it.each([
		["empty", "", "Key is required."],
		["with a space", "a b", "Use only letters"],
		["a duplicate", "str", '"str" is already used'],
	])("rejects a key that is %s", async (_name, typed, message) => {
		const { onSetKey, user } = setup(grid(), FIRST);

		await user.clear(row(2, "key"));
		if (typed) await user.type(row(2, "key"), typed);
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent(message);
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("reorders and removes rows, keeping each item's id", async () => {
		const { onSetKey, user } = setup(grid(), FIRST);
		expect(screen.getByRole("button", { name: "Move row 1 up" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Move row 2 down" })).toBeDisabled();

		await user.click(screen.getByRole("button", { name: "Move row 1 down" }));
		expect(onSetKey).toHaveBeenLastCalledWith("items", [ITEMS[1], ITEMS[0]]);

		await user.click(screen.getByRole("button", { name: "Remove row 1" }));
		expect(onSetKey).toHaveBeenLastCalledWith("items", [ITEMS[1]]);
	});

	it("focuses the label of the item asked for", () => {
		render(
			<Inspector
				schema={grid()}
				selection={FIRST}
				focusItem={{ index: 1 }}
				onSetKey={vi.fn()}
			/>,
		);

		expect(row(2, "label")).toHaveFocus();
	});

	it("leaves items that aren't {key, label} strings to the Code tab", () => {
		setup(grid([{ key: "a", label: 1 }]), FIRST);

		expect(screen.getByText(/Set in the Code tab: items/)).toBeInTheDocument();
		expect(screen.queryByRole("group", { name: "Items" })).not.toBeInTheDocument();
	});
});

describe("Code-tab-only keys", () => {
	it("are listed with a way to open the Code tab", async () => {
		const { onOpenCode, user } = setup(
			layout({ type: "text", name: "mod", formula: { op: "add", args: [1, 2] } }),
			FIRST,
		);

		expect(screen.getByText(/Set in the Code tab: formula/)).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Edit in the Code tab" }));

		expect(onOpenCode).toHaveBeenCalled();
	});
});
