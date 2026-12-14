import { describe, expect, it } from "vitest";
import type { SheetElement, SheetSchema } from "../-components/types";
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

	it("inserts into the grid slot that matches its form", () => {
		const compact = {
			schema_version: 1,
			elements: [{ type: "grid", name: "g", items: [], row: [] }],
		};
		expect(() => insert(compact, ["elements", 0], "row", 0, input("v"))).not.toThrow();
		expect(() =>
			insert(
				compact,
				["elements", 0],
				"content",
				0,
				el({ type: "grid_row", key: "a", content: [] }),
			),
		).toThrow(TreeOpError);

		const explicit = {
			schema_version: 1,
			elements: [{ type: "grid", name: "g", content: [] }],
		};
		expect(() =>
			insert(
				explicit,
				["elements", 0],
				"content",
				0,
				el({ type: "grid_row", key: "a", content: [] }),
			),
		).not.toThrow();
		expect(() => insert(explicit, ["elements", 0], "row", 0, input("v"))).toThrow(
			TreeOpError,
		);
	});

	it("rejects a node the slot doesn't accept", () => {
		const grid = {
			schema_version: 1,
			elements: [{ type: "grid", name: "g", content: [] }],
		};
		expect(() => insert(grid, ["elements", 0], "content", 0, input("v"))).toThrow(
			TreeOpError,
		);
		expect(() =>
			insert(
				sample(),
				["elements", 0],
				"content",
				0,
				el({ type: "grid_row", key: "a", content: [] }),
			),
		).toThrow(TreeOpError);
		expect(() =>
			insert(sample(), null, "elements", 0, el({ type: "grid_header", content: [] })),
		).toThrow(TreeOpError);
	});

	it("refuses a field at the root but leaves a legacy root's other operations alone", () => {
		const legacy = {
			schema_version: 1,
			elements: [input("a"), input("b"), { type: "section", content: [] }],
		};
		expect(() => insert(legacy, null, "elements", 0, input("c"))).toThrow(TreeOpError);
		expect(() =>
			insert(legacy, null, "elements", 0, el({ type: "section", content: [] })),
		).not.toThrow();

		expect(move(legacy, ["elements", 0], 1).schema.elements.map((e) => e.type)).toEqual(
			["input", "input", "section"],
		);
		expect(duplicate(legacy, ["elements", 0]).selection).toEqual(["elements", 1]);
		expect(remove(legacy, ["elements", 1]).schema.elements).toHaveLength(2);
	});

	it("allows a row add/remove button only inside a repeater template", () => {
		const button = el({ type: "button", label: "Add", on_click: { row: "add" } });
		const layout = {
			schema_version: 1,
			elements: [
				{ type: "repeater", name: "r", content: [{ type: "group", content: [] }] },
				{ type: "section", content: [] },
			],
		};
		expect(() => insert(layout, null, "elements", 0, button)).toThrow(TreeOpError);
		expect(() => insert(layout, ["elements", 1], "content", 0, button)).toThrow(
			TreeOpError,
		);
		expect(() => insert(layout, ["elements", 0], "content", 0, button)).not.toThrow();
		expect(() =>
			insert(layout, ["elements", 0, "content", 0], "content", 0, button),
		).not.toThrow();
		expect(() => insert(layout, ["elements", 0], "header", 0, button)).toThrow(
			TreeOpError,
		);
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

	it("does not mutate its input and rejects a missing path", () => {
		const before = sample();
		expect(() => remove(before, ["elements", 0, "content", 0])).not.toThrow();
		expect(() => remove(before, ["elements", 7])).toThrow(TreeOpError);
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
});

describe("duplicate", () => {
	it("inserts the copy right after the original and selects it", () => {
		const result = duplicate(sample(), ["elements", 0, "content", 0]);
		const content = (result.schema.elements[0] as { content: { name?: string }[] })
			.content;
		expect(content.map((n) => n.name)).toEqual(["str", "str_2", "dex", undefined]);
		expect(result.selection).toEqual(["elements", 0, "content", 1]);
	});

	it("drops copied ids at every depth, including grid items, but keeps the original's", () => {
		const layout = {
			schema_version: 1,
			elements: [
				{
					type: "section",
					id: "s1",
					content: [
						{
							type: "grid",
							name: "stats",
							id: "g1",
							items: [{ id: "i1", key: "a", label: "A" }],
							row: [{ type: "input", name: "score", id: "f1" }],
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

	it("leaves a loop's data items alone even when an entry has an id key", () => {
		const layout = {
			schema_version: 1,
			elements: [{ type: "loop", items: [{ id: "keep", label: "x" }], content: [] }],
		};
		const copy = duplicate(layout, ["elements", 0]).schema.elements[1];
		expect(copy).toMatchObject({ items: [{ id: "keep", label: "x" }] });
	});

	it("renames a colliding name past existing numbered copies", () => {
		const layout = { schema_version: 1, elements: [input("str"), input("str_2")] };
		const result = duplicate(layout, ["elements", 0]);
		expect(result.schema.elements.map((n) => (n as { name: string }).name)).toEqual([
			"str",
			"str_3",
			"str_2",
		]);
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

	it("only renames against the original's own scope", () => {
		const layout = {
			schema_version: 1,
			elements: [
				input("qty"),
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
