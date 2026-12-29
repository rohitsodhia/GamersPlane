import { describe, expect, it } from "vitest";
import type { NodePath } from "../-components/node-path";
import type { SheetElement, SheetSchema } from "../-components/types";
import { PALETTE } from "./descriptors";
import {
	canInsertEntry,
	describeTarget,
	insertTarget,
	insideLabel,
	moveNotice,
	newNode,
	renameNotice,
} from "./targets";
import type { MoveResult } from "./tree-ops";

const layoutOf = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

const ROW = layoutOf({
	type: "section",
	orient_children: "horizontal",
	content: [{ type: "input", name: "dex" }],
});
const COLUMN = layoutOf({
	type: "section",
	content: [{ type: "input", name: "dex" }],
});
const CHILD = ["elements", 0, "content", 0];

describe("moveNotice", () => {
	const field = { type: "input", name: "qty" } as SheetElement;
	const notice = (node: SheetElement, result: Partial<MoveResult>) =>
		moveNotice(node, { renamed: [], valuesLeft: null, ...result } as MoveResult);

	it.each([
		["repeater", null, 'Moved Text field "qty" out of repeating rows.'],
		["grid_row", null, 'Moved Text field "qty" out of a table.'],
		["repeater", "template_grid", 'Moved Text field "qty" into a table\'s rows.'],
		[null, "grid_row", 'Moved Text field "qty" into a table row.'],
	] as const)("says where a field went from %s to %s", (from, to, start) => {
		expect(notice(field, { valuesLeft: { from, to } })).toBe(
			`${start} Values already saved for it won't carry over, and formulas that refer to it may need updating.`,
		);
	});

	it("speaks of a table row's fields, and of another table", () => {
		const row = { type: "grid_row", key: "a", content: [] } as SheetElement;

		expect(notice(row, { valuesLeft: { from: null, to: null } })).toBe(
			"Moved Table row to another table. Values already saved for its fields won't carry over, and formulas that refer to them may need updating.",
		);
	});

	it("lists renames when nothing else happened, and is silent for a plain move", () => {
		const renamed = ["a", "b", "c"].map((from) => ({ from, to: `${from}_2` }));

		expect(notice(field, { renamed })).toBe(
			'Moved Text field "qty". Renamed "a" to "a_2", "b" to "b_2", and "c" to "c_2".',
		);
		expect(notice(field, {})).toBeNull();
	});
});

describe("renameNotice", () => {
	it("names three blocks that couldn't follow and counts the rest", () => {
		const missed = ["a", "b", "c", "d", "e"].map(
			(name) => ({ type: "input", name }) as SheetElement,
		);

		expect(
			renameNotice({ from: "x", to: "y", updated: 0, options: false, missed }),
		).toBe(
			'Renamed "x" to "y". Some references couldn\'t be updated in Text field "a", Text field "b", Text field "c", and 2 more. Update them in the Code tab.',
		);
	});
});

describe("insideLabel", () => {
	it.each([
		["grid", "Add row"],
		["section", "Add inside"],
	])("%s reads %s", (type, label) => {
		expect(insideLabel({ type } as SheetElement)).toBe(label);
	});
});

describe("newNode in a group whose label has no text", () => {
	it("names the field as it would in an unlabelled group", () => {
		const layout = layoutOf({ type: "group", content: [{ type: "label" }] });
		const target = insertTarget(layout, ["elements", 0], null);
		const entry = PALETTE.find((candidate) => candidate.id === "input");
		if (!entry) throw new Error("no input preset");

		expect(newNode(layout, target, entry)).toEqual({ type: "input", name: "field" });
	});
});

describe("describeTarget", () => {
	it("says left of or right of in a horizontal parent", () => {
		expect(describeTarget(insertTarget(ROW, CHILD, "before"))).toBe(
			'Adds left of Text field "dex".',
		);
		expect(describeTarget(insertTarget(ROW, CHILD, "after"))).toBe(
			'Adds right of Text field "dex".',
		);
	});

	it("says after, not right of, in a vertical parent", () => {
		expect(describeTarget(insertTarget(COLUMN, CHILD, "after"))).toBe(
			'Adds after Text field "dex".',
		);
	});
});

describe("Table row and Header row", () => {
	const entry = (id: string) => {
		const found = PALETTE.find((e) => e.id === id);
		if (!found) throw new Error(`no palette entry ${id}`);
		return found;
	};
	const offered = (layout: SheetSchema, path: NodePath, id: string) =>
		canInsertEntry(layout, insertTarget(layout, path, "inside"), entry(id));

	const HEADER = { type: "grid_header", content: [{ type: "text", text: "Bonus" }] };
	const gridOf = (...content: unknown[]) =>
		layoutOf({ type: "grid", name: "saves", content });
	const GRID_PATH = ["elements", 0];

	it("offers both inside a grid with no header", () => {
		const layout = gridOf({ type: "grid_row", key: "row_1", content: [] });
		expect(offered(layout, GRID_PATH, "grid_row")).toBe(true);
		expect(offered(layout, GRID_PATH, "grid_header")).toBe(true);
	});

	it("stops offering a header once the grid has one", () => {
		const layout = gridOf(HEADER);
		expect(offered(layout, GRID_PATH, "grid_row")).toBe(true);
		expect(offered(layout, GRID_PATH, "grid_header")).toBe(false);
	});

	it("copies the cells of the row it is added beside, with a fresh key and label", () => {
		const layout = gridOf({
			type: "grid_row",
			key: "row_1",
			content: [
				{ type: "text", id: "t1", text: "Row 1" },
				{ type: "input", id: "i1", name: "fort" },
			],
		});
		const row = newNode(
			layout,
			insertTarget(layout, ["elements", 0, "content", 0], "after"),
			entry("grid_row"),
		);
		expect(row).toEqual({
			type: "grid_row",
			key: "row_2",
			content: [
				{ type: "text", text: "Row 2" },
				{ type: "input", name: "fort" },
			],
		});
	});

	it("copies the last row when added inside the grid, and starts from one cell with no rows", () => {
		const layout = gridOf(HEADER, {
			type: "grid_row",
			key: "row_1",
			content: [{ type: "input", name: "fort" }],
		});
		expect(
			newNode(layout, insertTarget(layout, GRID_PATH, "inside"), entry("grid_row")),
		).toEqual({
			type: "grid_row",
			key: "row_2",
			content: [{ type: "input", name: "fort" }],
		});

		const bare = gridOf(HEADER);
		expect(
			newNode(bare, insertTarget(bare, GRID_PATH, "inside"), entry("grid_row")),
		).toEqual({
			type: "grid_row",
			key: "row_1",
			content: [{ type: "text", text: "Row 1" }],
		});
	});
});
