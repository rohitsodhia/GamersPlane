import { describe, expect, it } from "vitest";
import type { SheetElement, SheetSchema } from "../-components/types";
import {
	complexKeysFor,
	DESCRIPTORS,
	ELEMENT_TYPES,
	isHeaderCell,
	PALETTE,
	typeLabel,
	visibleFields,
} from "./descriptors";
import type { NodePath } from "./paths";
import { canInsert } from "./placement";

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

describe("complexKeysFor", () => {
	it("reports formula, roll, styles, and other Code-tab-only keys that are present", () => {
		const node = el({
			type: "text",
			name: "m",
			formula: { op: "+", args: [1, 2, 3] },
			styles: { color: 5 },
		});
		expect(complexKeysFor(node).sort()).toEqual(["formula", "styles"]);
	});

	it("leaves a formula to the editor when it can be written as text", () => {
		const node = el({ type: "text", name: "m", formula: { ref: "hp" } });
		expect(complexKeysFor(node)).toEqual([]);
	});

	it("leaves a roll to the Code tab only when the roll form can't hold it", () => {
		const label = (roll: unknown) => el({ type: "label", text: "x", roll });
		expect(complexKeysFor(label({ dice: "1d20" }))).toEqual([]);
		expect(complexKeysFor(label({ reason: "x" }))).toEqual(["roll"]);
		expect(complexKeysFor(label("1d20"))).toEqual(["roll"]);
		expect(
			complexKeysFor(
				el({
					type: "template_grid",
					name: "g",
					items: [],
					template: [],
					label_roll: { dice: 20 },
				}),
			),
		).toEqual(["label_roll"]);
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

	it("flags a button's on_click and a loop's items", () => {
		expect(
			complexKeysFor(el({ type: "button", label: "x", on_click: { row: "add" } })),
		).toEqual(["on_click"]);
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
		expect(keys({ type: "text", text: "hi" })).toEqual(["text", "class", "styles"]);
		expect(keys({ type: "text", name: "m", formula: 1 })).toEqual([
			"name",
			"format",
			"size",
			"class",
			"styles",
		]);
	});

	it("hides a field the Code tab owns, and a loop's count once it has items", () => {
		expect(
			keys({ type: "select", name: "s", values: [{ value: "a", label: "A" }] }),
		).not.toContain("values");
		expect(keys({ type: "loop", count: 2, content: [] })).toContain("count");
		expect(keys({ type: "loop", items: [{ a: 1 }], content: [] })).not.toContain(
			"count",
		);
	});

	it.each([
		["plain", {}, true],
		["rich", { richtext: true }, false],
		["rich and already live", { richtext: true, live: true }, true],
	])("offers live on a %s text box: %s", (_case, extra, offered) => {
		expect(keys({ type: "textarea", name: "t", ...extra }).includes("live")).toBe(
			offered,
		);
	});

	it("hides what a rich text box ignores", () => {
		const shown = keys({ type: "textarea", name: "t", richtext: true, default: "x" });

		for (const key of ["rows", "maxlength", "default"]) {
			expect(shown).not.toContain(key);
			expect(keys({ type: "textarea", name: "t" })).toContain(key);
		}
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
