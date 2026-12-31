import { describe, expect, it } from "vitest";
import type { NodePath } from "../-components/node-path";
import type { SheetElement, SheetSchema } from "../-components/types";
import { getNode } from "./paths";
import * as ops from "./tree-ops";
import { TreeOpError } from "./tree-ops";

// Fixtures are written as plain literals, so the layout argument is loosened here.
type Tail<F> = F extends (first: never, ...rest: infer R) => unknown ? R : never;
const insert = (layout: unknown, ...rest: Tail<typeof ops.insert>) =>
	ops.insert(layout as SheetSchema, ...rest);
const remove = (layout: unknown, ...rest: Tail<typeof ops.remove>) =>
	ops.remove(layout as SheetSchema, ...rest);
const move = (layout: unknown, ...rest: Tail<typeof ops.move>) =>
	ops.move(layout as SheetSchema, ...rest);
const duplicate = (layout: unknown, ...rest: Tail<typeof ops.duplicate>) =>
	ops.duplicate(layout as SheetSchema, ...rest);
const setKey = (layout: unknown, ...rest: Tail<typeof ops.setKey>) =>
	ops.setKey(layout as SheetSchema, ...rest);

function deepFreeze<T>(value: T): T {
	if (value && typeof value === "object") {
		for (const child of Object.values(value)) deepFreeze(child);
		Object.freeze(value);
	}
	return value;
}

const el = (node: unknown) => node as SheetElement;
const input = (name: string, extra: object = {}) =>
	el({ type: "input", name, ...extra });

// Frozen, so any in-place mutation by an op throws.
function sample(): SheetSchema {
	return deepFreeze({
		schema_version: 1,
		elements: [
			{
				type: "section",
				content: [
					{ type: "input", name: "str", id: "id-str", maxlength: 3, size: "sm" },
					{ type: "input", name: "dex", id: "id-dex" },
					{ type: "label", text: "tail" },
				],
			},
			{ type: "header", text: "H" },
		],
	}) as SheetSchema;
}

describe("insert", () => {
	it.each([
		["an empty object", {}],
		["a layout with an empty elements list", { schema_version: 1, elements: [] }],
	])("bootstraps a sheet from %s", (_name, layout) => {
		const result = insert(
			layout,
			null,
			"elements",
			0,
			el({ type: "section", content: [] }),
		);
		expect(result.schema).toEqual({
			schema_version: 1,
			elements: [{ type: "section", content: [] }],
		});
		expect(Object.keys(result.schema)).toEqual(["schema_version", "elements"]);
		expect(result.selection).toEqual(["elements", 0]);
	});

	it("inserts at an index, shifts later siblings, and selects the new node", () => {
		const before = sample();
		const result = insert(before, ["elements", 0], "content", 1, input("con"));
		const names = (
			result.schema.elements[0] as { content: { name?: string }[] }
		).content.map((c) => c.name ?? "-");
		expect(names).toEqual(["str", "con", "dex", "-"]);
		expect(result.selection).toEqual(["elements", 0, "content", 1]);
	});

	it("does not mutate its input and shares untouched subtrees", () => {
		const before = sample();
		const result = insert(before, ["elements", 0], "content", 0, input("con"));
		expect(before.elements[0]).not.toBe(result.schema.elements[0]);
		expect(before.elements[1]).toBe(result.schema.elements[1]);
	});

	it("creates a missing slot array after the node's existing keys", () => {
		const layout = {
			schema_version: 1,
			elements: [{ type: "repeater", name: "r", content: [] }],
		};
		const result = insert(
			layout,
			["elements", 0],
			"header",
			0,
			el({ type: "text", text: "h" }),
		);
		expect(Object.keys(result.schema.elements[0])).toEqual([
			"type",
			"name",
			"content",
			"header",
		]);
	});

	it("refuses a field at the root but leaves a legacy root's other operations alone", () => {
		const legacy = {
			schema_version: 1,
			elements: [input("a"), input("b"), { type: "section", content: [] }],
		};
		expect(() => insert(legacy, null, "elements", 0, input("c"))).toThrow(TreeOpError);

		expect(move(legacy, ["elements", 0], 1).schema.elements.map((e) => e.type)).toEqual(
			["input", "input", "section"],
		);
		expect(duplicate(legacy, ["elements", 0]).selection).toEqual(["elements", 1]);
		expect(remove(legacy, ["elements", 1]).schema.elements).toHaveLength(2);
	});

	it("rejects a missing parent and an out-of-range index", () => {
		expect(() => insert(sample(), ["elements", 9], "content", 0, input("v"))).toThrow(
			TreeOpError,
		);
		expect(() => insert(sample(), ["elements", 0], "content", 4, input("v"))).toThrow(
			TreeOpError,
		);
		expect(() => insert(sample(), ["elements", 0], "content", -1, input("v"))).toThrow(
			TreeOpError,
		);
	});
});

describe("insert into a custom-row table", () => {
	const row = (key: string) => ({ type: "grid_row", key, content: [] });
	const header = { type: "grid_header", content: [] };
	const typesAfter = (result: ops.OpResult) =>
		(
			result.schema.elements[0] as unknown as { content: { type: string }[] }
		).content.map((child) => child.type);
	const gridOf = (...content: unknown[]) => ({
		schema_version: 1,
		elements: [{ type: "grid", name: "g", content }],
	});

	it("puts a header first whatever index it was given", () => {
		const result = insert(
			gridOf(row("a"), row("b")),
			["elements", 0],
			"content",
			2,
			el(header),
		);
		expect(typesAfter(result)).toEqual(["grid_header", "grid_row", "grid_row"]);
		expect(result.selection).toEqual(["elements", 0, "content", 0]);
	});

	it("keeps a row behind the header even when asked to go before it", () => {
		const result = insert(
			gridOf(header, row("a")),
			["elements", 0],
			"content",
			0,
			el(row("b")),
		);
		expect(typesAfter(result)).toEqual(["grid_header", "grid_row", "grid_row"]);
		expect(result.selection).toEqual(["elements", 0, "content", 1]);
	});

	it("lets a row go first when there is no header", () => {
		const result = insert(
			gridOf(row("a")),
			["elements", 0],
			"content",
			0,
			el(row("b")),
		);
		expect(
			(result.schema.elements[0] as unknown as { content: { key: string }[] })
				.content[0].key,
		).toBe("b");
	});
});

describe("remove", () => {
	const content = (schema: SheetSchema) =>
		(schema.elements[0] as { content: SheetElement[] }).content;

	it("selects the sibling that takes the removed node's place", () => {
		const result = remove(sample(), ["elements", 0, "content", 0]);
		expect(content(result.schema).map((n) => n.type)).toEqual(["input", "label"]);
		expect(result.selection).toEqual(["elements", 0, "content", 0]);
	});

	it("selects the previous sibling when the last one is removed", () => {
		expect(remove(sample(), ["elements", 0, "content", 2]).selection).toEqual([
			"elements",
			0,
			"content",
			1,
		]);
	});

	it("selects the parent when the only child is removed", () => {
		const layout = {
			schema_version: 1,
			elements: [
				{ type: "section", orient_children: "horizontal", content: [input("a")] },
			],
		};
		const result = remove(layout, ["elements", 0, "content", 0]);
		expect(result.selection).toEqual(["elements", 0]);
		expect(result.schema.elements[0]).toEqual({
			type: "section",
			orient_children: "horizontal",
			content: [],
		});
	});

	it("selects nothing when the last root element is removed", () => {
		const result = remove({ schema_version: 1, elements: [input("a")] }, [
			"elements",
			0,
		]);
		expect(result.schema.elements).toEqual([]);
		expect(result.selection).toBeNull();
	});
});

describe("move", () => {
	const types = (schema: SheetSchema) =>
		(schema.elements[0] as { content: SheetElement[] }).content.map(
			(n) => (n as { name?: string }).name ?? n.type,
		);

	it("swaps with the neighbour and selects the node at its new index", () => {
		const down = move(sample(), ["elements", 0, "content", 0], 1);
		expect(types(down.schema)).toEqual(["dex", "str", "label"]);
		expect(down.selection).toEqual(["elements", 0, "content", 1]);
		const up = move(sample(), ["elements", 0, "content", 2], -1);
		expect(types(up.schema)).toEqual(["str", "label", "dex"]);
		expect(up.selection).toEqual(["elements", 0, "content", 1]);
	});

	it("stays inside its own slot: the first node can't move up and the last can't move down", () => {
		const before = sample();
		const first = move(before, ["elements", 0, "content", 0], -1);
		expect(first.schema).toBe(before);
		expect(first.selection).toEqual(["elements", 0, "content", 0]);
		expect(move(before, ["elements", 0, "content", 2], 1).schema).toBe(before);
		expect(move(before, ["elements", 1], 1).schema).toBe(before);
	});

	describe("in a custom-row table", () => {
		const row = (key: string) => ({ type: "grid_row", key, content: [] });
		const header = { type: "grid_header", content: [] };
		const gridOf = (...content: unknown[]) =>
			({
				schema_version: 1,
				elements: [{ type: "grid", name: "g", content }],
			}) as unknown as SheetSchema;
		const keysOf = (schema: SheetSchema) =>
			(
				schema.elements[0] as unknown as {
					content: { type: string; key?: string }[];
				}
			).content.map((n) => n.key ?? n.type);

		it("leaves a row under the header and the header above its rows", () => {
			const layout = gridOf(header, row("a"), row("b"));
			const up = move(layout, ["elements", 0, "content", 1], -1);
			expect(up.schema).toBe(layout);
			expect(up.selection).toEqual(["elements", 0, "content", 1]);
			expect(move(layout, ["elements", 0, "content", 0], 1).schema).toBe(layout);
		});

		it("still swaps two rows", () => {
			const result = move(
				gridOf(header, row("a"), row("b")),
				["elements", 0, "content", 2],
				-1,
			);
			expect(keysOf(result.schema)).toEqual(["grid_header", "b", "a"]);
			expect(result.selection).toEqual(["elements", 0, "content", 1]);
		});
	});
});

describe("moveTo", () => {
	const moveTo = (layout: unknown, ...rest: Tail<typeof ops.moveTo>) =>
		ops.moveTo(layout as SheetSchema, ...rest);
	const canMoveTo = (layout: unknown, ...rest: Tail<typeof ops.canMoveTo>) =>
		ops.canMoveTo(layout as SheetSchema, ...rest);
	const doc = (...elements: unknown[]) =>
		deepFreeze({ schema_version: 1, elements }) as SheetSchema;
	const section = (...content: unknown[]) => ({ type: "section", content });
	const repeater = (...content: unknown[]) => ({
		type: "repeater",
		name: "gear",
		content,
	});
	const namesIn = (node: unknown) =>
		(node as { content: { name?: string }[] }).content.map((child) => child.name);
	const ROOT = "elements";

	it.each([
		[0, 3, ["b", "c", "a"], 2],
		[2, 0, ["c", "a", "b"], 0],
	])(
		"moves %i to %i within a list, counting the block's old place",
		(from, index, names, landed) => {
			const layout = doc(section(input("a"), input("b"), input("c")));

			const result = moveTo(
				layout,
				["elements", 0, "content", from],
				["elements", 0],
				"content",
				index,
			);

			expect(namesIn(result.schema.elements[0])).toEqual(names);
			expect(result.selection).toEqual(["elements", 0, "content", landed]);
		},
	);

	it("returns the layout untouched when the block stays where it is", () => {
		const layout = doc(section(input("a"), input("b")));

		const result = moveTo(
			layout,
			["elements", 0, "content", 0],
			["elements", 0],
			"content",
			1,
		);

		expect(result.schema).toBe(layout);
	});

	it("adjusts the destination for the block leaving an earlier place", () => {
		const layout = doc(section(input("a"), section(input("b"))));

		const result = moveTo(
			layout,
			["elements", 0, "content", 0],
			["elements", 0, "content", 1],
			"content",
			1,
		);

		expect(result.selection).toEqual(["elements", 0, "content", 0, "content", 1]);
		expect(namesIn(getNode(result.schema, ["elements", 0, "content", 0]))).toEqual([
			"b",
			"a",
		]);
		expect(result.valuesLeft).toBeNull();
	});

	it("refuses to put a block inside itself or its descendants", () => {
		const layout = doc(section(section(section())));
		const from: NodePath = ["elements", 0, "content", 0];

		for (const parent of [from, [...from, "content", 0]]) {
			expect(() => moveTo(layout, from, parent, "content", 0)).toThrow("into itself");
		}
	});

	it("applies the destination slot's rules, but not to a move within a list", () => {
		const layout = doc(
			section(
				{ type: "label", text: "loose" },
				{
					type: "group",
					content: [{ type: "label", text: "one" }, input("a")],
				},
				{
					type: "group",
					content: [
						{ type: "label", text: "x" },
						{ type: "label", text: "y" },
					],
				},
			),
		);
		const at = ["elements", 0, "content"];

		expect(canMoveTo(layout, [...at, 0], [...at, 1], "content", 0, true)).toBe(false);
		expect(canMoveTo(layout, [...at, 0], null, ROOT, 1, true)).toBe(false);
		expect(
			canMoveTo(layout, [...at, 2, "content", 0], [...at, 2], "content", 2, true),
		).toBe(true);
	});

	it("keeps a table's header first, and says when that moves the block elsewhere", () => {
		const layout = doc({
			type: "grid",
			name: "g",
			content: [
				{ type: "grid_header", content: [] },
				{ type: "grid_row", key: "a", content: [] },
				{ type: "grid_row", key: "b", content: [] },
			],
		});
		const grid = ["elements", 0];
		const row: NodePath = [...grid, "content", 2];

		expect(moveTo(layout, row, grid, "content", 0).selection).toEqual([
			...grid,
			"content",
			1,
		]);
		expect(canMoveTo(layout, row, grid, "content", 0, true)).toBe(false);
		expect(canMoveTo(layout, row, grid, "content", 0, false)).toBe(true);
		expect(canMoveTo(layout, row, grid, "content", 1, true)).toBe(true);
	});

	it("renames what collides in the scope it joins, keeping ids", () => {
		const layout = doc(
			section(input("qty", { id: "outer" })),
			repeater(section(input("qty", { id: "inner" }), input("own"))),
		);

		const result = moveTo(
			layout,
			["elements", 1, "content", 0],
			["elements", 0],
			"content",
			1,
		);

		const moved = getNode(result.schema, ["elements", 0, "content", 1]);
		expect((moved as { content: unknown[] }).content).toEqual([
			{ type: "input", name: "qty_2", id: "inner" },
			{ type: "input", name: "own" },
		]);
		expect(result.renamed).toEqual([{ from: "qty", to: "qty_2" }]);
		expect(result.valuesLeft).toEqual({ from: "repeater", to: null });
	});

	it("retargets a moved toggle at its renamed collapsible, but not one left behind", () => {
		const toggle = { type: "collapsible-toggle", target: "note", label: "Note" };
		const note = { type: "collapsible", name: "note", content: [] };
		const layout = doc(section(note, toggle), repeater(section(toggle, note), toggle));

		const result = moveTo(
			layout,
			["elements", 1, "content", 0],
			["elements", 0],
			"content",
			2,
		);

		expect(getNode(result.schema, ["elements", 0, "content", 2])).toEqual(
			section({ ...toggle, target: "note_2" }, { ...note, name: "note_2" }),
		);
		expect(getNode(result.schema, ["elements", 0, "content", 1])).toEqual(toggle);
		expect(getNode(result.schema, ["elements", 1, "content", 0])).toEqual(toggle);
	});

	it("keeps a field's name when only the collapsible moving with it shares it", () => {
		const stats = {
			type: "collapsible",
			name: "stats",
			content: [input("stats")],
		};
		const layout = doc(section(), repeater(stats));

		const result = moveTo(
			layout,
			["elements", 1, "content", 0],
			["elements", 0],
			"content",
			0,
		);

		expect(result.renamed).toEqual([]);
		expect(getNode(result.schema, ["elements", 0, "content", 0])).toEqual(stats);
	});

	it("leaves no values behind when nothing stored changes scope", () => {
		const layout = doc(section({ type: "header", text: "H" }), repeater());

		const result = moveTo(
			layout,
			["elements", 0, "content", 0],
			["elements", 1],
			"content",
			0,
		);

		expect(result.valuesLeft).toBeNull();
		expect(result.renamed).toEqual([]);
	});

	it("gives a row a free key in another table, and counts its values as left behind", () => {
		const row = (key: string) => ({
			type: "grid_row",
			key,
			content: [input("score")],
		});
		const layout = doc(
			{ type: "grid", name: "one", content: [row("row_1")] },
			{ type: "grid", name: "two", content: [row("row_1")] },
		);

		const result = moveTo(
			layout,
			["elements", 0, "content", 0],
			["elements", 1],
			"content",
			1,
		);

		const moved = getNode(result.schema, ["elements", 1, "content", 1]);
		expect(moved).toEqual({ ...row("row_2") });
		expect(result.renamed).toEqual([{ from: "row_1", to: "row_2" }]);
		expect(result.valuesLeft).toEqual({ from: null, to: null });
	});

	it("leaves the destination's place alone when the block leaves a later one", () => {
		const layout = doc(section(section(), input("a")));

		const result = moveTo(
			layout,
			["elements", 0, "content", 1],
			["elements", 0, "content", 0],
			"content",
			0,
		);

		expect(result.selection).toEqual(["elements", 0, "content", 0, "content", 0]);
	});

	it("renames a calculated field moved to where its name is taken", () => {
		const total = { type: "text", name: "total", formula: 0 };
		const layout = doc(section(input("total")), repeater(total));

		const result = moveTo(
			layout,
			["elements", 1, "content", 0],
			["elements", 0],
			"content",
			1,
		);

		expect(getNode(result.schema, ["elements", 0, "content", 1])).toEqual({
			...total,
			name: "total_2",
		});
		expect(result.renamed).toEqual([{ from: "total", to: "total_2" }]);
	});

	it("won't take a row button out of its repeating rows along with its section", () => {
		const button = { type: "button", label: "×", on_click: { row: "remove" } };
		const layout = doc(section(), repeater(section(button)));
		const from: NodePath = ["elements", 1, "content", 0];

		expect(() => moveTo(layout, from, ["elements", 0], "content", 0)).toThrow(
			TreeOpError,
		);
		expect(
			canMoveTo(layout, ["elements", 1], ["elements", 0], "content", 0, true),
		).toBe(true);
	});

	it("won't offer a move that takes the Name field out of the sheet's root", () => {
		const layout = doc(section(input("name")), repeater());

		expect(
			canMoveTo(
				layout,
				["elements", 0, "content", 0],
				["elements", 1],
				"content",
				0,
				true,
			),
		).toBe(false);
	});
});

describe("duplicate", () => {
	it("refuses to copy a table header, leaving the layout alone", () => {
		const layout = {
			schema_version: 1,
			elements: [
				{
					type: "grid",
					name: "g",
					content: [{ type: "grid_header", content: [] }],
				},
			],
		};
		expect(() => duplicate(layout, ["elements", 0, "content", 0])).toThrow(
			"A table has only one header",
		);
		expect(layout.elements[0].content).toHaveLength(1);
	});

	it("leaves a table row's field names alone, since each row is its own scope", () => {
		const layout = {
			schema_version: 1,
			elements: [
				{ type: "input", name: "bonus" },
				{
					type: "grid",
					name: "g",
					content: [
						{
							type: "grid_row",
							key: "fort",
							content: [{ type: "input", name: "bonus" }],
						},
					],
				},
			],
		};
		const result = duplicate(layout, ["elements", 1, "content", 0]);
		expect(getNode(result.schema, result.selection as NodePath)).toMatchObject({
			key: "fort_2",
			content: [{ name: "bonus" }],
		});
	});

	it("inserts the copy right after the original and selects it", () => {
		const result = duplicate(sample(), ["elements", 0, "content", 0]);
		const content = (result.schema.elements[0] as { content: { name?: string }[] })
			.content;
		expect(content.map((n) => n.name)).toEqual(["str", "str_2", "dex", undefined]);
		expect(result.selection).toEqual(["elements", 0, "content", 1]);
	});

	it("drops copied ids at every depth, including template grid items, but keeps the original's", () => {
		const layout = {
			schema_version: 1,
			elements: [
				{
					type: "section",
					id: "s1",
					content: [
						{
							type: "template_grid",
							name: "stats",
							id: "g1",
							items: [{ id: "i1", key: "a", label: "A" }],
							template: [{ type: "input", name: "score", id: "f1" }],
						},
					],
				},
			],
		};
		const result = duplicate(layout, ["elements", 0]);
		const [original, copy] = result.schema
			.elements as unknown as typeof layout.elements;
		expect(JSON.stringify(original)).toContain('"id"');
		expect(JSON.stringify(copy)).not.toContain('"id"');
		expect(copy.content[0]).toMatchObject({
			name: "stats_2",
			items: [{ key: "a", label: "A" }],
		});
	});

	it("gives a duplicated custom row a key its grid does not use, and keeps its cells", () => {
		const layout = {
			schema_version: 1,
			elements: [
				{
					type: "grid",
					name: "saves",
					content: [
						{ type: "grid_row", key: "fort", id: "r1", content: [input("fort")] },
						{ type: "grid_row", key: "fort_2", content: [] },
					],
				},
			],
		};
		const result = duplicate(layout, ["elements", 0, "content", 0]);
		const content = (result.schema.elements[0] as unknown as { content: unknown[] })
			.content;
		expect(content.map((row) => (row as { key: string }).key)).toEqual([
			"fort",
			"fort_3",
			"fort_2",
		]);
		expect(content[1]).toEqual({
			type: "grid_row",
			key: "fort_3",
			content: [input("fort")],
		});
	});

	it("leaves a loop's data items alone even when an entry has an id key", () => {
		const layout = {
			schema_version: 1,
			elements: [{ type: "loop", items: [{ id: "keep", label: "x" }], content: [] }],
		};
		const copy = duplicate(layout, ["elements", 0]).schema.elements[1];
		expect(copy).toMatchObject({ items: [{ id: "keep", label: "x" }] });
	});

	it("renames colliding names nested in the copied subtree, but not names in a copied repeater's rows", () => {
		const layout = {
			schema_version: 1,
			elements: [
				{
					type: "section",
					content: [input("a"), { type: "repeater", name: "r", content: [input("a")] }],
				},
			],
		};
		const copy = duplicate(layout, ["elements", 0]).schema.elements[1] as unknown as {
			content: { name: string; content?: { name: string }[] }[];
		};
		expect(copy.content[0].name).toBe("a_2");
		expect(copy.content[1].name).toBe("r_2");
		expect(copy.content[1].content?.[0].name).toBe("a");
	});

	it("retargets copied toggles at the renamed collapsible, not at a field sharing its name", () => {
		// A fresh object each time: the copy's clone would keep a shared one shared.
		const toggle = (target = "note") => ({
			type: "collapsible-toggle",
			target,
			label: "Note",
		});
		const layout = {
			schema_version: 1,
			elements: [
				{
					type: "section",
					content: [
						input("note"),
						toggle(),
						{ type: "collapsible", name: "note", content: [] },
						toggle("elsewhere"),
						{ type: "repeater", name: "r", content: [toggle()] },
					],
				},
				toggle(),
			],
		};
		const result = duplicate(layout, ["elements", 0]);
		const copy = getNode(result.schema, ["elements", 1]) as unknown as {
			content: { name?: string; target?: string; content?: { target: string }[] }[];
		};
		expect(copy.content[0].name).toBe("note_2");
		expect(copy.content[2].name).toBe("note_3");
		expect(copy.content[1].target).toBe("note_3");
		expect(copy.content[3].target).toBe("elsewhere");
		expect(copy.content[4].content?.[0].target).toBe("note");
		expect(getNode(result.schema, ["elements", 2])).toEqual(toggle());
	});

	it("gives a copied calculated field a name of its own", () => {
		const layout = {
			schema_version: 1,
			elements: [
				{ type: "section", content: [{ type: "text", name: "total", formula: 0 }] },
			],
		};
		const result = duplicate(layout, ["elements", 0, "content", 0]);
		expect(getNode(result.schema, result.selection as NodePath)).toMatchObject({
			name: "total_2",
		});
	});

	it("only renames against the original's own scope", () => {
		const layout = {
			schema_version: 1,
			elements: [
				input("qty_2"),
				{ type: "repeater", name: "r", content: [input("qty")] },
			],
		};
		const result = duplicate(layout, ["elements", 1, "content", 0]);
		const rows = (
			result.schema.elements[1] as unknown as { content: { name: string }[] }
		).content;
		expect(rows.map((n) => n.name)).toEqual(["qty", "qty_2"]);
	});
});

describe("setKey", () => {
	const node = (schema: SheetSchema) =>
		(schema.elements[0] as { content: SheetElement[] }).content[0];
	const path = ["elements", 0, "content", 0];

	it("replaces a value in place, keeping the key order", () => {
		const result = setKey(sample(), path, "maxlength", 9);
		expect(Object.keys(node(result.schema))).toEqual([
			"type",
			"name",
			"id",
			"maxlength",
			"size",
		]);
		expect(node(result.schema)).toMatchObject({ maxlength: 9 });
		expect(result.selection).toEqual(path);
	});

	it("appends a new key last", () => {
		const result = setKey(sample(), path, "live", true);
		expect(Object.keys(node(result.schema)).at(-1)).toBe("live");
	});

	it("removes a key when the value is undefined, keeping the rest in order", () => {
		const result = setKey(sample(), path, "id", undefined);
		expect(Object.keys(node(result.schema))).toEqual([
			"type",
			"name",
			"maxlength",
			"size",
		]);
	});

	it("returns the same layout for a change that changes nothing", () => {
		const before = sample();
		expect(setKey(before, path, "maxlength", 3).schema).toBe(before);
		expect(setKey(before, path, "live", undefined).schema).toBe(before);
	});

	it("refuses to change the type and rejects a missing path", () => {
		expect(() => setKey(sample(), path, "type", "textarea")).toThrow(TreeOpError);
		expect(() => setKey(sample(), ["elements", 9], "name", "x")).toThrow(TreeOpError);
	});
});

describe("setValueType", () => {
	const FIRST: NodePath = ["elements", 0];
	const convert = (node: object, wholeNumber: boolean) =>
		ops.setValueType(
			deepFreeze({ schema_version: 1, elements: [node] }) as SheetSchema,
			FIRST,
			wholeNumber,
		).schema.elements[0];

	it.each([
		["+3", 3],
		[4, 4],
	])("makes the default %j the number %j", (before, after) => {
		expect(convert({ type: "input", name: "a", default: before }, true)).toEqual({
			type: "input",
			name: "a",
			value_type: "int",
			default: after,
		});
	});

	it("removes a default that isn't a whole number", () => {
		expect(convert({ type: "input", name: "a", default: "1d6" }, true)).toEqual({
			type: "input",
			name: "a",
			value_type: "int",
		});
	});

	it("drops a negative default unless negatives are allowed", () => {
		const node = { type: "input", name: "a", default: "-3" };
		expect(convert(node, true)).not.toHaveProperty("default");
		expect(convert({ ...node, allow_negative: true }, true)).toHaveProperty(
			"default",
			-3,
		);
	});

	it("drops the suggestion list, which only text takes", () => {
		const node = { type: "input", name: "a", autocomplete: "skills" };
		expect(convert(node, true)).not.toHaveProperty("autocomplete");
	});

	it("drops the number-only keys going back to text, keeping the default as a string", () => {
		const node = {
			type: "input",
			name: "a",
			value_type: "int",
			allow_negative: true,
			format: "signed",
			default: -2,
		};
		expect(convert(node, false)).toEqual({
			type: "input",
			name: "a",
			default: "-2",
		});
	});
});

describe("setAllowNegative", () => {
	it.each([
		[-5, undefined],
		["-5", undefined],
		[0, 0],
	])("turning it off leaves the default %j as %j", (before, after) => {
		const layout = deepFreeze({
			schema_version: 1,
			elements: [{ type: "input", name: "a", allow_negative: true, default: before }],
		}) as SheetSchema;

		const { schema } = ops.setAllowNegative(layout, ["elements", 0], false);

		expect((schema.elements[0] as { default?: unknown }).default).toBe(after);
	});
});

describe("renameField", () => {
	const GROUP: NodePath = ["elements", 0, "content", 0];
	const field = (label: string, control: object) => ({
		type: "group",
		content: [{ type: "label", text: label }, control],
	});
	const sheet = (first: object, ...others: object[]) =>
		deepFreeze({
			schema_version: 1,
			elements: [{ type: "section", content: [first, ...others] }],
		}) as SheetSchema;
	const rename = (layout: unknown, label: string, path: NodePath = GROUP) =>
		ops.renameField(layout as SheetSchema, path, label);
	const groupAt = (result: ops.OpResult, path: NodePath = GROUP) =>
		getNode(result.schema, path) as unknown as {
			content: { text?: string; name?: string }[];
		};

	it("renames a placeholder name along with the label, as one result", () => {
		const result = rename(
			sheet(field("Label", { type: "input", name: "field" })),
			"Strength",
		);

		expect(groupAt(result).content).toEqual([
			{ type: "label", text: "Strength" },
			{ type: "input", name: "strength" },
		]);
		expect(result.selection).toEqual(GROUP);
	});

	it("names a group's only calculated field, but not one that sits beside a control", () => {
		const calculated = { type: "text", name: "calculated", formula: 0 };
		const alone = rename(sheet(field("Label", calculated)), "Modifier");
		expect(groupAt(alone).content[1].name).toBe("modifier");

		const beside = rename(
			sheet({
				type: "group",
				content: [
					{ type: "label", text: "Label" },
					{ type: "input", name: "field" },
					calculated,
				],
			}),
			"Modifier",
		);
		expect(groupAt(beside).content.map((child) => child.name)).toEqual([
			undefined,
			"modifier",
			"calculated",
		]);
	});

	it.each([
		["textarea", { type: "textarea", name: "textarea_2" }],
		["checkbox", { type: "checkbox", name: "checkbox" }],
		["select", { type: "select", name: "select", values: ["a"] }],
	])("treats the %s preset's placeholder as generated", (_type, control) => {
		const result = rename(sheet(field("Label", control)), "Notes");
		expect(groupAt(result).content[1].name).toBe("notes");
	});

	it("keeps following while the name is the slug of the previous label", () => {
		const result = rename(
			sheet(field("Strength", { type: "input", name: "strength" })),
			"Brawn",
		);
		expect(groupAt(result).content[1].name).toBe("brawn");
	});

	it("follows a name that only differs by the unique suffix its old label needed", () => {
		const result = rename(
			sheet(
				field("Strength", { type: "input", name: "strength_2" }),
				input("strength"),
			),
			"Brawn",
		);
		expect(groupAt(result).content[1].name).toBe("brawn");
	});

	it("stops following once the name was edited by hand", () => {
		const result = rename(
			sheet(field("Strength", { type: "input", name: "str" })),
			"Brawn",
		);
		expect(groupAt(result).content).toEqual([
			{ type: "label", text: "Brawn" },
			{ type: "input", name: "str" },
		]);
	});

	it("adds a suffix when the slug is taken in scope", () => {
		const result = rename(
			sheet(field("Label", { type: "input", name: "field" }), input("brawn")),
			"Brawn",
		);
		expect(groupAt(result).content[1].name).toBe("brawn_2");
	});

	it("types into a label that has no text yet", () => {
		const result = rename(
			sheet({
				type: "group",
				content: [{ type: "label" }, { type: "input", name: "field" }],
			}),
			"Brawn",
		);
		expect(groupAt(result).content).toEqual([
			{ type: "label", text: "Brawn" },
			{ type: "input", name: "brawn" },
		]);
	});

	it("returns the same layout when the label doesn't change", () => {
		const before = sheet(field("Label", { type: "input", name: "field" }));
		expect(rename(before, "Label").schema).toBe(before);
	});

	it("changes the label but leaves the name for a label starting with a digit", () => {
		const result = rename(
			sheet(field("Label", { type: "input", name: "field" })),
			"3 Strikes",
		);
		expect(groupAt(result).content).toEqual([
			{ type: "label", text: "3 Strikes" },
			{ type: "input", name: "field" },
		]);
	});

	it("leaves every name alone when the group's control is ambiguous", () => {
		const result = rename(
			sheet({
				type: "group",
				content: [
					{ type: "label", text: "Label" },
					{ type: "input", name: "field" },
					{ type: "input", name: "field_2" },
				],
			}),
			"Brawn",
		);
		expect(groupAt(result).content.map((c) => c.name)).toEqual([
			undefined,
			"field",
			"field_2",
		]);
	});

	it("uses the scope of a repeater's row template, not the sheet's", () => {
		const layout = deepFreeze({
			schema_version: 1,
			elements: [
				{
					type: "section",
					content: [
						input("brawn"),
						{
							type: "repeater",
							name: "r",
							content: [field("Label", { type: "input", name: "field" })],
						},
					],
				},
			],
		}) as SheetSchema;
		const path: NodePath = ["elements", 0, "content", 1, "content", 0];

		expect(groupAt(rename(layout, "Brawn", path), path).content[1].name).toBe("brawn");
	});

	it("refuses an element that isn't a group, and a group with no label", () => {
		expect(() => rename(sheet(input("a")), "x")).toThrow(TreeOpError);
		expect(() => rename(sheet({ type: "group", content: [input("a")] }), "x")).toThrow(
			TreeOpError,
		);
	});
});

describe("setLabelText", () => {
	const labelAt = (index: number): NodePath => ["elements", 0, "content", index];
	const sheet = deepFreeze({
		schema_version: 1,
		elements: [
			{
				type: "section",
				content: [
					{
						type: "group",
						content: [
							{ type: "label", text: "Label" },
							{ type: "label", text: "Second" },
							{ type: "input", name: "field" },
						],
					},
					{ type: "label", text: "Loose" },
				],
			},
		],
	}) as SheetSchema;
	const inGroup = (index: number): NodePath => [
		"elements",
		0,
		"content",
		0,
		"content",
		index,
	];

	it("sends a group's first label through renameField and keeps the label selected", () => {
		const result = ops.setLabelText(sheet, inGroup(0), "Brawn");
		const content = (
			getNode(result.schema, ["elements", 0, "content", 0]) as unknown as {
				content: { name?: string }[];
			}
		).content;

		expect(content[2].name).toBe("brawn");
		expect(result.selection).toEqual(inGroup(0));
	});

	it("only sets the text of a later label or one outside a group", () => {
		const second = ops.setLabelText(sheet, inGroup(1), "Other");
		expect(getNode(second.schema, inGroup(2))).toEqual({
			type: "input",
			name: "field",
		});
		expect(getNode(second.schema, inGroup(1))).toMatchObject({ text: "Other" });

		const loose = ops.setLabelText(sheet, labelAt(1), "Free");
		expect(getNode(loose.schema, labelAt(1))).toMatchObject({ text: "Free" });
	});
});

describe("setGroupControlName", () => {
	const sheet = (...content: object[]) =>
		deepFreeze({
			schema_version: 1,
			elements: [{ type: "section", content: [{ type: "group", content }] }],
		}) as SheetSchema;
	const GROUP: NodePath = ["elements", 0, "content", 0];

	it("sets the bound control's name and keeps the group selected", () => {
		const result = ops.setGroupControlName(
			sheet({ type: "label", text: "L" }, { type: "input", name: "a" }),
			GROUP,
			"b",
		);
		expect(getNode(result.schema, [...GROUP, "content", 1])).toEqual({
			type: "input",
			name: "b",
		});
		expect(result.selection).toEqual(GROUP);
	});

	it("refuses when no single control can be told", () => {
		expect(() =>
			ops.setGroupControlName(sheet({ type: "label", text: "L" }), GROUP, "b"),
		).toThrow(TreeOpError);
	});
});

describe("a group's label field", () => {
	const group = (...content: object[]) => ({ type: "group", content });
	const sheet = (...content: object[]) =>
		deepFreeze({
			schema_version: 1,
			elements: [{ type: "section", content }],
		}) as SheetSchema;
	const SECTION: NodePath = ["elements", 0];
	const FIRST_GROUP: NodePath = [...SECTION, "content", 0];
	const contentAt = (schema: SheetSchema, path: NodePath = FIRST_GROUP) =>
		(getNode(schema, path) as unknown as { content: object[] }).content;
	const flagged = (name: string) => input(name, { attach_label: true });

	it("flags the first field added and not the next", () => {
		const one = insert(sheet(group()), FIRST_GROUP, "content", 0, input("a"));
		const two = insert(one.schema, FIRST_GROUP, "content", 1, input("b"));

		expect(contentAt(two.schema)).toEqual([flagged("a"), input("b")]);
	});

	it("flags the field already there, not one moved in ahead of it with a flag", () => {
		const { schema } = ops.moveTo(
			sheet(group(input("old")), flagged("new")),
			[...SECTION, "content", 1],
			FIRST_GROUP,
			"content",
			0,
		);

		expect(contentAt(schema)).toEqual([input("new"), flagged("old")]);
	});

	it("drops a moved field's flag where one is taken, and flags none left behind", () => {
		const { schema } = ops.moveTo(
			sheet(group(flagged("a")), group(flagged("b"), input("c"))),
			[...SECTION, "content", 1, "content", 0],
			FIRST_GROUP,
			"content",
			1,
		);

		expect(contentAt(schema)).toEqual([flagged("a"), input("b")]);
		expect(contentAt(schema, [...SECTION, "content", 1])).toEqual([input("c")]);
	});

	it.each([
		["a flagged field", flagged("a")],
		["a sole unflagged field", input("a")],
	])("leaves only the original flagged when duplicating %s", (_case, original) => {
		const { schema } = duplicate(sheet(group(original)), [
			...FIRST_GROUP,
			"content",
			0,
		]);

		expect(contentAt(schema)).toEqual([flagged("a"), input("a_2")]);
	});

	it("flags the field of an inserted group, but not of a group inside an inserted block", () => {
		const added = el(group(input("a")));
		const direct = insert(sheet(), SECTION, "content", 0, added);
		expect(contentAt(direct.schema)).toEqual([flagged("a")]);

		// The required Name block must match the API's default layout.
		const wrapped = el({ type: "section", content: [added] });
		const nested = insert(sheet(), null, "elements", 1, wrapped);
		expect(getNode(nested.schema, ["elements", 1])).toEqual(wrapped);
	});

	it("unticks the group's other fields when one is ticked, but unticking ticks none", () => {
		const before = sheet(group(flagged("a"), input("b")));
		const second = [...FIRST_GROUP, "content", 1];

		const ticked = ops.setAttachLabel(before, second, true);
		expect(contentAt(ticked.schema)).toEqual([input("a"), flagged("b")]);
		expect(ticked.selection).toEqual(second);

		const unticked = ops.setAttachLabel(ticked.schema, second, false);
		expect(contentAt(unticked.schema)).toEqual([input("a"), input("b")]);
	});
});

describe("setRowRemoveButton", () => {
	const REMOVE = { type: "button", label: "×", on_click: { row: "remove" } };
	const repeater = (...content: object[]) =>
		deepFreeze({
			schema_version: 1,
			elements: [
				{
					type: "section",
					content: [{ type: "repeater", name: "r", content }],
				},
			],
		}) as SheetSchema;
	const REPEATER: NodePath = ["elements", 0, "content", 0];
	const templateOf = (result: ops.OpResult) =>
		(getNode(result.schema, REPEATER) as unknown as { content: object[] }).content;

	it("appends the button last, keeping the repeater selected", () => {
		const result = ops.setRowRemoveButton(
			repeater(input("a"), input("b")),
			REPEATER,
			true,
		);
		expect(templateOf(result)).toEqual([input("a"), input("b"), REMOVE]);
		expect(result.selection).toEqual(REPEATER);
	});

	it("adds nothing when a remove button is already there", () => {
		const before = repeater(input("a"), REMOVE);
		expect(ops.setRowRemoveButton(before, REPEATER, true).schema).toBe(before);
	});

	it("removes every remove button, nested ones too, and keeps add buttons", () => {
		const add = { type: "button", label: "Add", on_click: { row: "add" } };
		const result = ops.setRowRemoveButton(
			repeater(
				input("a"),
				REMOVE,
				{ type: "section", content: [add, REMOVE, input("c")] },
				REMOVE,
			),
			REPEATER,
			false,
		);
		expect(templateOf(result)).toEqual([
			input("a"),
			{ type: "section", content: [add, input("c")] },
		]);
		expect(result.selection).toEqual(REPEATER);
	});

	it("ignores a nested repeater's own remove button", () => {
		const nested = { type: "repeater", name: "inner", content: [REMOVE] };
		const before = repeater(input("a"), nested);
		expect(ops.setRowRemoveButton(before, REPEATER, false).schema).toBe(before);
	});
});
