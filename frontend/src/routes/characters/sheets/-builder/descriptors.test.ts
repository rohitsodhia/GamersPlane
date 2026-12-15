import { describe, expect, it } from "vitest";
import type { SheetElement, SheetSchema } from "../-components/types";
import {
	canInsert,
	complexKeysFor,
	DESCRIPTORS,
	ELEMENT_TYPES,
	type ElementType,
	isHeaderCell,
	PALETTE,
	slotAxis,
	slotsOf,
	typeLabel,
	visibleFields,
} from "./descriptors";
import type { NodePath } from "./paths";

const el = (node: unknown) => node as SheetElement;
const layoutOf = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

const CHILD_SLOT_KEYS = ["content", "header", "template"];

/** Every parent/slot/child triple below the root elements. */
function* placements(
	layout: SheetSchema,
	path: NodePath = [],
	nodes: SheetElement[] = layout.elements,
	listKey = "elements",
): Generator<{ parentPath: NodePath; slot: string; child: SheetElement }> {
	for (const [index, child] of nodes.entries()) {
		const childPath = [...path, listKey, index];
		if (path.length > 0) yield { parentPath: path, slot: listKey, child };
		for (const key of CHILD_SLOT_KEYS) {
			const list = (child as unknown as Record<string, unknown>)[key];
			if (Array.isArray(list)) {
				yield* placements(layout, childPath, list as SheetElement[], key);
			}
		}
	}
}

describe("registry", () => {
	it("withholds the palette from Code-tab-only types and the retired loop and button", () => {
		const hidden = ELEMENT_TYPES.filter(
			(type) => DESCRIPTORS[type].palette === false,
		).sort();
		expect(hidden).toEqual(["button", "collapsible-toggle", "loop"]);
	});

	it("orders the palette groups and entries", () => {
		const byGroup = (group: string) =>
			PALETTE.filter((e) => e.group === group).map((e) => e.label);
		expect(byGroup("Layout")).toEqual([
			"Section",
			"Row",
			"Column",
			"Group",
			"Collapsible",
		]);
		expect(byGroup("Fields")).toEqual([
			"Text field",
			"Long text",
			"Checkbox",
			"Dropdown",
		]);
		expect(byGroup("Text")).toEqual(["Label", "Header", "Text"]);
		expect(byGroup("Tables and lists")).toEqual([
			"Table",
			"Templated Table",
			"Repeating rows",
			"Table row",
			"Header row",
			"Bulleted list",
		]);
	});

	it("builds each Fields entry as the bare control, with fresh names", () => {
		const taken = new Set<string>();
		const ctx = {
			uniqueName: (base: string) => {
				let name = base;
				for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
				taken.add(name);
				return name;
			},
		};
		const made = (id: string) =>
			PALETTE.find((entry) => entry.id === id)?.template(ctx) as unknown as {
				name?: string;
			};

		expect(made("input")).toEqual({ type: "input", name: "field" });
		expect(made("textarea")).toEqual({ type: "textarea", name: "textarea" });
		expect(made("checkbox")).toEqual({ type: "checkbox", name: "checkbox" });
		expect(made("select")).toEqual({
			type: "select",
			name: "select",
			values: ["Option 1", "Option 2"],
		});
		expect(made("input").name).toBe("field_2");
	});

	it("builds Group as a label-only group whose slot takes fields and text but not blocks", () => {
		const group = PALETTE.find((entry) => entry.id === "group");
		const made = group?.template({ uniqueName: (b) => b }) as SheetElement;
		expect(made).toEqual({
			type: "group",
			content: [{ type: "label", text: "Label" }],
		});

		const layout = layoutOf(made);
		const accepts = (type: string) =>
			canInsert(layout, ["elements", 0], "content", el({ type }));
		for (const type of ["input", "textarea", "select", "checkbox", "label", "text"]) {
			expect(accepts(type), type).toBe(true);
		}
		for (const type of ["section", "header", "group"]) {
			expect(accepts(type), type).toBe(false);
		}
	});

	it("builds every template out of nodes their parent's slots accept", () => {
		for (const type of ELEMENT_TYPES) {
			const template = DESCRIPTORS[type].template({ uniqueName: (base) => base });
			const layout = layoutOf(template);
			for (const { parentPath, slot, child } of placements(layout)) {
				expect(
					canInsert(layout, parentPath, slot, child),
					`${type} template: ${child.type}`,
				).toBe(true);
			}
		}
	});

	it("offers Section, Row, and Column as presets that all create a section", () => {
		const made = (id: string) =>
			PALETTE.find((entry) => entry.id === id)?.template({ uniqueName: (b) => b });
		expect(PALETTE.filter((e) => e.type === "section").map((e) => e.id)).toEqual([
			"section",
			"row",
			"column",
		]);
		expect(made("section")).toEqual({ type: "section", content: [] });
		expect(made("row")).toEqual({
			type: "section",
			orient_children: "horizontal",
			content: [],
		});
		expect(made("column")).toEqual({
			type: "section",
			width: "15rem",
			grow: 1,
			content: [],
		});
	});

	it("lists a palette entry for every palette type, and none for the hidden ones", () => {
		const types = new Set(PALETTE.map((entry) => entry.type));
		for (const type of ELEMENT_TYPES) {
			expect(types.has(type), type).toBe(DESCRIPTORS[type].palette !== false);
		}
	});

	it("asks the context for a unique name for every named template", () => {
		const asked: string[] = [];
		const ctx = {
			uniqueName: (base: string) => {
				asked.push(base);
				return `${base}_x`;
			},
		};
		for (const type of ELEMENT_TYPES) {
			const template = DESCRIPTORS[type].template(ctx) as { name?: string };
			if (template.name !== undefined) expect(template.name).toMatch(/_x$/);
		}
		expect(asked.length).toBeGreaterThan(0);
	});
});

describe("slotsOf", () => {
	it("offers a template grid a template and header, and a grid only content", () => {
		const keys = (node: unknown) => slotsOf(el(node)).map((slot) => slot.key);
		expect(keys({ type: "template_grid", name: "g", items: [], template: [] })).toEqual(
			["template", "header"],
		);
		expect(keys({ type: "grid", name: "g", content: [] })).toEqual(["content"]);
	});
});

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

	it("accepts only sections and collapsibles at the root, whatever the preset", () => {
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
			"list",
		] as const) {
			expect(rule(null, "elements", type), type).toBe(false);
		}
	});

	it("still lets those types go inside a section", () => {
		for (const type of [
			"group",
			"input",
			"header",
			"repeater",
			"grid",
			"template_grid",
		] as const) {
			expect(rule(0, "content", type), type).toBe(true);
		}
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

	it("lets a set/to button go anywhere content goes", () => {
		const setter = el({ type: "button", label: "x", on_click: { set: "hp", to: 1 } });
		expect(canInsert(layout, ["elements", 0], "content", setter)).toBe(true);
	});

	it("treats a hand-written button with no on_click as a plain button", () => {
		expect(
			canInsert(layout, ["elements", 0], "content", el({ type: "button", label: "x" })),
		).toBe(true);
	});
});

describe("slotAxis", () => {
	const axisOf = (node: unknown, slot = "content") =>
		slotAxis(layoutOf(node), ["elements", 0], slot);

	it.each([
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
			"a repeater with columns",
			{ type: "repeater", name: "r", columns: "1fr 1fr", content: [] },
			"horizontal",
		],
		["a grid row", { type: "grid_row", key: "a", content: [] }, "horizontal"],
	])("treats the content of %s as %s", (_name, node, expected) => {
		expect(axisOf(node)).toBe(expected);
	});

	it("treats a repeater's header as horizontal", () => {
		expect(axisOf({ type: "repeater", name: "r", content: [] }, "header")).toBe(
			"horizontal",
		);
	});

	it("treats the sheet root as vertical", () => {
		expect(slotAxis(layoutOf(), null, "elements")).toBe("vertical");
	});
});

describe("typeLabel", () => {
	it.each([
		[{ type: "section", content: [] }, "Section"],
		[{ type: "section", orient_children: "horizontal", content: [] }, "Row"],
		[{ type: "section", width: "10rem", content: [] }, "Column"],
		[{ type: "section", grow: 0, content: [] }, "Column"],
		[{ type: "section", orient_children: "horizontal", grow: 1, content: [] }, "Row"],
		[{ type: "group", content: [] }, "Group"],
		[{ type: "template_grid", name: "g", items: [], template: [] }, "Templated Table"],
		[{ type: "grid", name: "g", content: [] }, "Table"],
		[{ type: "repeater", name: "r", content: [] }, "Repeating rows"],
		[{ type: "list", variant: "unordered", content: [] }, "Bulleted list"],
	])("names %j as %s", (node, expected) => {
		expect(typeLabel(el(node))).toBe(expected);
	});
});

describe("section fields", () => {
	it("offers direction, width, grow, and classes on every section", () => {
		const keys = visibleFields(el({ type: "section", content: [] })).map((f) => f.key);
		expect(keys).toEqual(["orient_children", "width", "grow", "class"]);
	});
});

describe("complexKeysFor", () => {
	it("reports formula, roll, styles, and other Code-tab-only keys that are present", () => {
		const node = el({
			type: "text",
			name: "m",
			formula: 1,
			roll: { dice: "1d20" },
			styles: { color: "red" },
		});
		expect(complexKeysFor(node).sort()).toEqual(["formula", "roll", "styles"]);
	});

	it("reports nothing for a simple node", () => {
		expect(complexKeysFor(el({ type: "input", name: "x", size: "sm" }))).toEqual([]);
	});

	it("flags a loop's count only when it is a formula", () => {
		expect(complexKeysFor(el({ type: "loop", count: 3, content: [] }))).toEqual([]);
		expect(
			complexKeysFor(el({ type: "loop", count: { ref: "n" }, content: [] })),
		).toEqual(["count"]);
	});

	it("flags a select's values only when an option is a value/label pair", () => {
		expect(
			complexKeysFor(el({ type: "select", name: "s", values: ["a", "b"] })),
		).toEqual([]);
		expect(
			complexKeysFor(
				el({ type: "select", name: "s", values: ["a", { value: "b", label: "B" }] }),
			),
		).toEqual(["values"]);
	});

	it("flags a button's on_click, a template grid's non-string columns, and a loop's items", () => {
		expect(
			complexKeysFor(el({ type: "button", label: "x", on_click: { row: "add" } })),
		).toEqual(["on_click"]);
		expect(
			complexKeysFor(
				el({
					type: "template_grid",
					name: "g",
					items: [],
					columns: [{ track: "1fr" }],
					template: [],
				}),
			),
		).toEqual(["columns"]);
		expect(
			complexKeysFor(el({ type: "loop", items: [{ a: 1 }], content: [] })),
		).toEqual(["items"]);
		expect(
			complexKeysFor(
				el({ type: "loop", items: [{ key: "a", label: "A" }], content: [] }),
			),
		).toEqual(["items"]);
	});

	it("flags a template grid's items only when they aren't {key, label} strings", () => {
		const grid = (items: unknown) =>
			el({ type: "template_grid", name: "g", items, template: [] });
		expect(complexKeysFor(grid([{ key: "a", label: "A" }]))).toEqual([]);
		expect(complexKeysFor(grid([{ key: "a", label: 3 }]))).toEqual(["items"]);
		expect(complexKeysFor(grid("nope"))).toEqual(["items"]);
	});

	it("flags `columns` only when it isn't a list of strings", () => {
		const grid = (columns: unknown) =>
			el({ type: "grid", name: "g", content: [], columns });
		expect(complexKeysFor(grid(["1fr", "3rem"]))).toEqual([]);
		expect(complexKeysFor(grid([]))).toEqual([]);
		expect(complexKeysFor(grid(["1fr", 3]))).toEqual(["columns"]);
		expect(complexKeysFor(grid("1fr 3rem"))).toEqual(["columns"]);
	});
});

describe("isHeaderCell", () => {
	const TABLES = layoutOf(
		{
			type: "template_grid",
			name: "t",
			items: [],
			template: [{ type: "input", name: "v" }],
			header: [{ type: "text", text: "H" }],
		},
		{
			type: "grid",
			name: "g",
			content: [
				{ type: "grid_header", content: [{ type: "text", text: "H" }] },
				{ type: "grid_row", key: "r", content: [{ type: "text", text: "R" }] },
			],
		},
		{
			type: "repeater",
			name: "r",
			content: [{ type: "input", name: "f" }],
			header: [{ type: "text", text: "H" }],
		},
	);

	it.each([
		["a template grid's header", ["elements", 0, "header", 0], true],
		["a custom table's header row", ["elements", 1, "content", 0, "content", 0], true],
		["a repeater's header", ["elements", 2, "header", 0], true],
		["a template grid's row template", ["elements", 0, "template", 0], false],
		["a custom row's cell", ["elements", 1, "content", 1, "content", 0], false],
		["a repeater's row template", ["elements", 2, "content", 0], false],
		["a block at the top of the sheet", ["elements", 0], false],
	] as const)("is %s: %s", (_name, path, expected) => {
		expect(isHeaderCell(TABLES, path)).toBe(expected);
	});
});

describe("visibleFields", () => {
	const keys = (node: unknown) => visibleFields(el(node)).map((f) => f.key);

	it("shows the text field of a literal text and the name/format/size of a computed one", () => {
		expect(keys({ type: "text", text: "hi" })).toEqual(["text", "class"]);
		expect(keys({ type: "text", name: "m", formula: 1 })).toEqual([
			"name",
			"format",
			"size",
			"class",
		]);
	});

	it("hides a field the Code tab owns", () => {
		expect(keys({ type: "select", name: "s", values: ["a"] })).toContain("values");
		expect(
			keys({ type: "select", name: "s", values: [{ value: "a", label: "A" }] }),
		).not.toContain("values");
		expect(keys({ type: "loop", count: 2, content: [] })).toContain("count");
		expect(keys({ type: "loop", count: { ref: "n" }, content: [] })).not.toContain(
			"count",
		);
		expect(keys({ type: "loop", items: [{ a: 1 }], content: [] })).not.toContain(
			"count",
		);
	});

	it("gives every enum field its options", () => {
		for (const type of ELEMENT_TYPES) {
			for (const field of DESCRIPTORS[type].fields) {
				if (field.kind === "enum")
					expect(field.options?.length, `${type}.${field.key}`).toBeGreaterThan(0);
			}
		}
	});
});
