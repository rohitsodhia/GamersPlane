import { describe, expect, it } from "vitest";
import type { SheetElement, SheetSchema } from "../-components/types";
import { DESCRIPTORS, PALETTE } from "./descriptors";
import { canInsert, type ElementType, slotAxis } from "./placement";

const el = (node: unknown) => node as SheetElement;
const layoutOf = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

describe("canInsert", () => {
	const layout = layoutOf(
		{ type: "section", content: [] },
		{ type: "repeater", name: "r", content: [], header: [] },
		{ type: "template_grid", name: "g", items: [], template: [], header: [] },
		{ type: "grid", name: "e", content: [] },
	);

	const rule = (parent: number | null, slot: string, type: ElementType) =>
		canInsert(
			layout,
			parent === null ? null : ["elements", parent],
			slot,
			DESCRIPTORS[type].template({ uniqueName: (b) => b }),
		);

	it("keeps grid-only elements out of every slot but a grid's content", () => {
		expect(rule(null, "elements", "grid_row")).toBe(false);
		expect(rule(0, "content", "grid_header")).toBe(false);
		expect(rule(2, "template", "grid_row")).toBe(false);
		expect(rule(3, "content", "grid_row")).toBe(true);
		expect(rule(3, "content", "grid_header")).toBe(true);
		expect(rule(3, "content", "input")).toBe(false);
	});

	it("keeps labels out of repeater and grid headers but not out of row templates", () => {
		expect(rule(1, "header", "label")).toBe(false);
		expect(rule(2, "header", "label")).toBe(false);
		expect(rule(1, "header", "text")).toBe(true);
		expect(rule(1, "content", "label")).toBe(true);
	});

	it("accepts only sections and collapsibles at the root, whatever the preset, and the rest inside a section", () => {
		for (const type of ["section", "collapsible"] as const) {
			expect(rule(null, "elements", type)).toBe(true);
		}
		for (const entry of PALETTE.filter((e) => e.type === "section")) {
			const node = entry.template({ uniqueName: (b) => b });
			expect(canInsert(layout, null, "elements", node), entry.id).toBe(true);
		}
		for (const type of [
			"group",
			"input",
			"header",
			"repeater",
			"grid",
			"template_grid",
		] as const) {
			expect(rule(null, "elements", type), type).toBe(false);
			expect(rule(0, "content", type), type).toBe(true);
		}
		expect(rule(null, "elements", "list")).toBe(false);
	});

	it("rejects an unknown slot, a slot on a leaf, and the root's wrong slot name", () => {
		expect(rule(0, "row", "input")).toBe(false);
		expect(canInsert(layout, null, "content", el({ type: "input", name: "x" }))).toBe(
			false,
		);
		const withLeaf = layoutOf({ type: "input", name: "x" });
		expect(
			canInsert(withLeaf, ["elements", 0], "content", el({ type: "label", text: "t" })),
		).toBe(false);
	});

	it("places the row button only in a repeater's template, at any depth", () => {
		const nested = layoutOf({
			type: "repeater",
			name: "r",
			header: [],
			content: [
				{
					type: "section",
					orient_children: "horizontal",
					content: [{ type: "section", width: "15rem", content: [] }],
				},
			],
		});
		const button = el({ type: "button", label: "x", on_click: { row: "remove" } });
		expect(
			canInsert(nested, ["elements", 0, "content", 0, "content", 0], "content", button),
		).toBe(true);
		expect(canInsert(nested, ["elements", 0], "header", button)).toBe(false);
		expect(canInsert(nested, null, "elements", button)).toBe(false);
	});

	it("lets a set/to button, or one with no on_click, go anywhere content goes", () => {
		for (const on_click of [{ set: "hp", to: 1 }, undefined]) {
			const button = el({ type: "button", label: "x", on_click });
			expect(canInsert(layout, ["elements", 0], "content", button)).toBe(true);
		}
	});
});

describe("slotAxis", () => {
	const axisOf = (node: unknown, slot = "content") =>
		slotAxis(layoutOf(node), ["elements", 0], slot);

	it.each<[string, object, string, string?]>([
		["a section with no direction", { type: "section", content: [] }, "vertical"],
		[
			"a horizontal section",
			{ type: "section", orient_children: "horizontal", content: [] },
			"horizontal",
		],
		["a group", { type: "group", content: [] }, "horizontal"],
		[
			"a stacked group",
			{ type: "group", class: "boxed stacked", content: [] },
			"vertical",
		],
		["a default repeater", { type: "repeater", name: "r", content: [] }, "vertical"],
		[
			"a side-by-side repeater",
			{ type: "repeater", name: "r", row_layout: "row", content: [] },
			"horizontal",
		],
		[
			"a table repeater",
			{ type: "repeater", name: "r", row_layout: "table", content: [] },
			"horizontal",
		],
		[
			"a repeater with columns",
			{ type: "repeater", name: "r", columns: "1fr 1fr", content: [] },
			"horizontal",
		],
		["a grid row", { type: "grid_row", key: "a", content: [] }, "horizontal"],
		[
			"a repeater's header",
			{ type: "repeater", name: "r", content: [] },
			"horizontal",
			"header",
		],
	])("treats %s as %s", (_name, node, expected, slot) => {
		expect(axisOf(node, slot)).toBe(expected);
	});

	const label = { type: "label", text: "HP" };
	const hp = { type: "input", name: "hp" };
	it("keeps a one-control group in a column horizontal", () => {
		const column = {
			type: "section",
			content: [{ type: "group", content: [label, hp] }],
		};
		expect(slotAxis(layoutOf(column), ["elements", 0, "content", 0], "content")).toBe(
			"horizontal",
		);
	});

	it.each([
		["one control", { content: [label, hp] }, "vertical"],
		["several controls", { content: [label, hp, hp] }, "horizontal"],
		["the inline class", { class: "inline", content: [label, hp] }, "horizontal"],
	])("lays out a group in a row with %s", (_name, extra, expected) => {
		const row = {
			type: "section",
			orient_children: "horizontal",
			content: [{ type: "group", ...extra }],
		};
		expect(slotAxis(layoutOf(row), ["elements", 0, "content", 0], "content")).toBe(
			expected,
		);
	});

	it("treats the sheet root as vertical", () => {
		expect(slotAxis(layoutOf(), null, "elements")).toBe("vertical");
	});
});
