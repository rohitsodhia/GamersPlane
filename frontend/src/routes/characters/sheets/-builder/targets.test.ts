import { describe, expect, it } from "vitest";
import type { SheetElement, SheetSchema } from "../-components/types";
import { PALETTE } from "./descriptors";
import type { NodePath } from "./paths";
import {
	canInsertEntry,
	describeTarget,
	insertTarget,
	insertWording,
	insideLabel,
	newNode,
	slotTarget,
} from "./targets";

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

describe("insertWording", () => {
	it.each([
		["vertical", "before", "↑+", "Add before"],
		["vertical", "after", "↓+", "Add after"],
		["horizontal", "before", "←+", "Add to the left"],
		["horizontal", "after", "→+", "Add to the right"],
		["horizontal", "inside", "↳+", "Add inside"],
	] as const)("%s %s reads %s %s", (axis, mode, glyph, label) => {
		expect(insertWording(axis, mode)).toMatchObject({ glyph, label });
	});
});

describe("insideLabel", () => {
	it.each([
		["template_grid", "Add column"],
		["grid", "Add row"],
		["grid_row", "Add cell"],
		["grid_header", "Add cell"],
		["group", "Add field"],
		["section", "Add inside"],
	])("%s reads %s", (type, label) => {
		expect(insideLabel({ type } as SheetElement)).toBe(label);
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

	it("says before or after in a vertical parent", () => {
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

	it("offers neither at the root or inside any other container", () => {
		const layout = layoutOf(
			{ type: "section", content: [{ type: "group", content: [] }] },
			{ type: "template_grid", name: "t", items: [], template: [], header: [] },
		);
		for (const id of ["grid_row", "grid_header"]) {
			expect(
				canInsertEntry(layout, insertTarget(layout, null, null), entry(id)),
				id,
			).toBe(false);
			expect(offered(layout, ["elements", 0], id), id).toBe(false);
			expect(offered(layout, ["elements", 0, "content", 0], id), id).toBe(false);
			expect(
				canInsertEntry(
					layout,
					slotTarget(layout, ["elements", 1], "template"),
					entry(id),
				),
				id,
			).toBe(false);
		}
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
