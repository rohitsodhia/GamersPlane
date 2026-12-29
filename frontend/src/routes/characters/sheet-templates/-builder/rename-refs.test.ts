import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { type NodePath, pathKey } from "../-components/node-path";
import { parseTemplate } from "../-components/roll";
import type { SheetElement, SheetSchema } from "../-components/types";
import { refContext, refProblem } from "./field-refs";
import { getAt, getNode, setIn } from "./paths";
import { setKey } from "./tree-ops";

const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

const input = (name: string) => ({ type: "input", name });
const ref = (path: string) => ({ ref: path });
const computed = (name: string, formula: unknown) => ({
	type: "text",
	name,
	formula,
});
const grid = (name: string, keys: string[], template: unknown[]) => ({
	type: "template_grid",
	name,
	items: keys.map((key) => ({ key, label: key })),
	template,
});
const select = (name: string, values: unknown[], extra: object = {}) => ({
	type: "select",
	name,
	values,
	...extra,
});

const rename = (schema: SheetSchema, path: NodePath, to: unknown, key = "name") =>
	setKey(schema, path, key, to);
const renameRow = (schema: SheetSchema, index: number, from: string, to: string) => {
	const node = getNode(schema, ["elements", index]) as SheetElement & {
		items: { key: string }[];
	};
	return setKey(
		schema,
		["elements", index],
		"items",
		node.items.map((item) => (item.key === from ? { ...item, key: to } : item)),
	);
};
const at = (schema: SheetSchema, ...path: (string | number)[]) =>
	getAt(schema, ["elements", ...path]);

describe("reference sites", () => {
	it("follows formulas, conditions, rolls, button actions, and a loop's count", () => {
		const uses = ref("hp");
		const before = layout(
			input("hp"),
			{
				...computed("total", { op: "+", args: [uses, 1] }),
				class_when: { low: uses },
				style_when: [{ when: uses, styles: {} }],
				roll: { dice: "1d20+${ hp }", reason: "HP ${hp}, max ${hp}" },
			},
			{ type: "button", label: "x", on_click: { set: "hp", to: uses } },
			{ type: "loop", count: uses, content: [] },
		);

		const { schema, refs } = rename(before, ["elements", 0], "health");

		const next = ref("health");
		expect(at(schema, 1)).toMatchObject({
			formula: { op: "+", args: [next, 1] },
			class_when: { low: next },
			style_when: [{ when: next }],
			roll: {
				dice: "1d20+${ health }",
				reason: "HP ${health}, max ${health}",
			},
		});
		expect(at(schema, 2, "on_click")).toEqual({ set: "health", to: next });
		expect(at(schema, 3, "count")).toEqual(next);
		expect(refs).toMatchObject({ updated: 9, options: false, missed: [] });
	});

	it("leaves a template that doesn't parse, and other subtrees, as they were", () => {
		const other = { type: "section", content: [] };
		const before = layout(
			input("hp"),
			{ type: "label", text: "a", roll: { dice: "${hp}+${" } },
			other,
			computed("total", ref("hp")),
		);

		const { schema, refs } = rename(before, ["elements", 0], "health");

		expect(at(schema, 1)).toBe(before.elements[1]);
		expect(at(schema, 2)).toBe(other);
		expect(refs?.updated).toBe(1);
	});

	it("survives malformed JSON around the refs it does follow", () => {
		const before = layout(
			input("hp"),
			null,
			"text",
			{ type: "section", content: "nope" },
			{ type: "grid", name: "g", content: [null, { type: "grid_row" }] },
			{ type: "template_grid", name: "t", items: [null], template: 3 },
			select("pick", null as unknown as unknown[]),
			{ type: "loop", items: [null, 4], content: [null] },
			{ type: "button", on_click: null, class_when: [], style_when: {} },
			{ type: "label", roll: "1d20", style_when: [null] },
			computed("bad", { op: "+", args: "hp" }),
			computed("worse", { ref: "$(pick).$(" }),
			computed("fine", ref("hp")),
		);

		const { schema } = rename(before, ["elements", 0], "health");

		expect(at(schema, 12, "formula")).toEqual(ref("health"));
	});
});

describe("matching by identity", () => {
	const before = layout(
		input("mod"),
		{
			type: "repeater",
			name: "rows",
			header: [computed("head", ref("mod"))],
			content: [
				input("mod"),
				computed("a", ref("mod")),
				computed("b", ref("$row.mod")),
			],
		},
		grid("stats", ["str", "dex"], [input("mod"), computed("c", ref("$row.mod"))]),
		computed("d", { op: "+", args: [ref("stats.str.mod"), ref("stats.dex.mod")] }),
	);
	const formulas = (schema: SheetSchema) => [
		at(schema, 1, "header", 0, "formula"),
		at(schema, 1, "content", 1, "formula"),
		at(schema, 1, "content", 2, "formula"),
		at(schema, 2, "template", 1, "formula"),
		at(schema, 3, "formula"),
	];

	it("keeps a root field apart from a row's field of the same name", () => {
		const { schema } = rename(before, ["elements", 0], "bonus");

		expect(formulas(schema)).toEqual([
			ref("bonus"),
			ref("bonus"),
			ref("$row.mod"),
			ref("$row.mod"),
			at(before, 3, "formula"),
		]);
	});

	it("follows a row field only through $row in that row", () => {
		const { schema } = rename(before, ["elements", 1, "content", 0], "bonus");

		expect(formulas(schema)).toEqual([
			ref("mod"),
			ref("mod"),
			ref("$row.bonus"),
			ref("$row.mod"),
			at(before, 3, "formula"),
		]);
	});

	it("follows a templated table's field into every row's path", () => {
		const { schema } = rename(before, ["elements", 2, "template", 0], "bonus");

		expect(at(schema, 2, "template", 1, "formula")).toEqual(ref("$row.bonus"));
		expect(at(schema, 3, "formula")).toMatchObject({
			args: [ref("stats.str.bonus"), ref("stats.dex.bonus")],
		});
	});

	it("follows a table's name and one row's key, for that table only", () => {
		const tables = layout(
			grid("stats", ["str"], [input("mod")]),
			grid("saves", ["str"], [input("mod")]),
			computed("a", ref("stats.str.mod")),
			computed("b", ref("saves.str.mod")),
		);

		const named = rename(tables, ["elements", 0], "abilities").schema;
		const keyed = renameRow(tables, 0, "str", "might").schema;

		expect(at(named, 2, "formula")).toEqual(ref("abilities.str.mod"));
		expect(at(named, 3, "formula")).toEqual(ref("saves.str.mod"));
		expect(at(keyed, 2, "formula")).toEqual(ref("stats.might.mod"));
		expect(at(keyed, 3, "formula")).toEqual(ref("saves.str.mod"));
	});

	it("follows a custom-row table's key, including a table nested in a row", () => {
		const before = layout({
			type: "repeater",
			name: "rows",
			content: [
				{
					type: "grid",
					name: "ranges",
					content: [{ type: "grid_row", key: "near", content: [input("feet")] }],
				},
				computed("a", ref("$row.ranges.near.feet")),
			],
		});

		const { schema } = rename(
			before,
			["elements", 0, "content", 0, "content", 0],
			"close",
			"key",
		);

		expect(at(schema, 0, "content", 1, "formula")).toEqual(
			ref("$row.ranges.close.feet"),
		);
	});

	it("changes nothing when a shadowed duplicate is renamed", () => {
		const before = layout(input("hp"), input("hp"), computed("a", ref("hp")));

		const { schema, refs } = rename(before, ["elements", 1], "temp");

		expect(at(schema, 2, "formula")).toEqual(ref("hp"));
		expect(refs).toBeUndefined();
	});

	it("reads a loop's own conditions inside the loop and its count outside", () => {
		const before = layout(input("a"), input("c"), {
			type: "loop",
			items: [{ stat: "a", other: "c" }],
			class_when: { on: ref("$($item.stat)") },
			content: [{ type: "loop", count: ref("$($item.other)"), content: [] }],
		});

		const own = rename(before, ["elements", 0], "b").schema;
		const count = rename(before, ["elements", 1], "d").schema;

		expect(at(own, 2, "items")).toEqual([{ stat: "b", other: "c" }]);
		expect(at(count, 2, "items")).toEqual([{ stat: "a", other: "d" }]);
	});

	it("doesn't take a reorder or two changed keys for a rename", () => {
		const before = layout(
			grid("stats", ["str", "dex"], [input("mod")]),
			computed("a", ref("stats.str.mod")),
		);
		const items = at(before, 0, "items") as unknown[];

		const { schema, refs } = rename(
			before,
			["elements", 0],
			[items[1], items[0]],
			"items",
		);

		expect(at(schema, 1, "formula")).toEqual(ref("stats.str.mod"));
		expect(refs).toBeUndefined();
	});

	it("reads a templated table's label roll in its rows", () => {
		const before = layout({
			...grid("stats", ["str"], [input("mod")]),
			label_roll: { dice: "1d20+${$row.mod}" },
		});

		const { schema } = rename(before, ["elements", 0, "template", 0], "bonus");

		expect(at(schema, 0, "label_roll")).toEqual({ dice: "1d20+${$row.bonus}" });
	});
});

describe("collapsible toggles", () => {
	const toggle = { type: "collapsible-toggle", target: "notes", label: "t" };
	const region = { type: "collapsible", name: "notes", content: [] };
	const before = layout(region, toggle, input("notes"), computed("a", ref("notes")), {
		type: "repeater",
		name: "rows",
		content: [{ ...region }, { ...toggle }],
	});

	it("follow their own scope's collapsible, not a field of the same name", () => {
		const { schema, refs } = rename(before, ["elements", 0], "story");

		expect(at(schema, 1, "target")).toBe("story");
		expect(at(schema, 3, "formula")).toEqual(ref("notes"));
		expect(at(schema, 4, "content", 1, "target")).toBe("notes");
		expect(refs?.updated).toBe(1);
	});

	it("stay put when a field sharing the name is renamed", () => {
		const { schema } = rename(before, ["elements", 2], "story");

		expect(at(schema, 1, "target")).toBe("notes");
		expect(at(schema, 3, "formula")).toEqual(ref("story"));
	});

	it("stay put when a shadowed collapsible is renamed", () => {
		const twice = layout(region, { ...region }, toggle);

		const { schema } = rename(twice, ["elements", 1], "story");

		expect(at(schema, 2, "target")).toBe("notes");
	});
});

describe("dynamic refs", () => {
	it("renames the option values that spell a row, keeping labels and the default", () => {
		const before = layout(
			select("pick", [{ value: "str", label: "Strength" }, "dex"], {
				default: "str",
			}),
			grid("stats", ["str", "dex"], [input("mod")]),
			computed("a", ref("stats.$(pick).mod")),
		);

		const { schema, refs } = renameRow(before, 1, "str", "might");

		expect(at(schema, 0)).toMatchObject({
			values: [{ value: "might", label: "Strength" }, "dex"],
			default: "might",
		});
		expect(at(schema, 2, "formula")).toEqual(ref("stats.$(pick).mod"));
		expect(refs).toMatchObject({ updated: 1, options: true, missed: [] });
	});

	it("follows a static segment and the inner ref when every option agrees", () => {
		const before = layout(
			select("pick", ["str", "dex"]),
			grid("stats", ["str", "dex"], [input("mod")]),
			computed("a", ref("stats.$(pick).mod")),
		);

		const mod = rename(before, ["elements", 1, "template", 0], "bonus").schema;
		const pick = rename(before, ["elements", 0], "stat").schema;

		expect(at(mod, 2, "formula")).toEqual(ref("stats.$(pick).bonus"));
		expect(at(pick, 2, "formula")).toEqual(ref("stats.$(stat).mod"));
	});

	it("leaves a static segment until the last row it names is renamed", () => {
		const row = (key: string) => ({
			type: "grid_row",
			key,
			content: [input("mod")],
		});
		const before = layout(
			select("pick", ["str", "dex"]),
			{ type: "grid", name: "stats", content: [row("str"), row("dex")] },
			computed("a", ref("stats.$(pick).mod")),
		);
		const cell = (i: number) => ["elements", 1, "content", i, "content", 0];

		const first = rename(before, cell(0), "bonus");
		expect(at(first.schema, 2, "formula")).toEqual(ref("stats.$(pick).mod"));
		expect(first.refs).toMatchObject({
			updated: 0,
			missed: [{ name: "a" }],
		});

		const last = rename(first.schema, cell(1), "bonus");
		expect(at(last.schema, 2, "formula")).toEqual(ref("stats.$(pick).bonus"));
		expect(last.refs).toMatchObject({ updated: 1, missed: [] });
	});

	it("leaves an option another ref reads as something else, and reports the select", () => {
		const before = layout(
			select("pick", ["str"]),
			grid("stats", ["str"], [input("mod")]),
			grid("saves", ["str"], [input("mod")]),
			computed("a", ref("stats.$(pick).mod")),
			computed("b", ref("saves.$(pick).mod")),
		);

		const { schema, refs } = renameRow(before, 1, "str", "might");

		expect(at(schema, 0, "values")).toEqual(["str"]);
		expect(refs).toMatchObject({ updated: 0, missed: [{ name: "pick" }] });
	});

	it("ignores a use of the option that doesn't resolve", () => {
		const before = layout(
			select("pick", ["str"]),
			grid("stats", ["str"], [input("mod")]),
			computed("a", ref("stats.$(pick).mod")),
			grid("saves", ["str"], [input("other")]),
			computed("b", ref("saves.$(pick).mod")),
		);

		const { schema } = renameRow(before, 1, "str", "might");

		expect(at(schema, 0, "values")).toEqual(["might"]);
	});

	it("leaves and reports an option whose new value is already listed", () => {
		const before = layout(
			select("pick", ["str", "might"]),
			grid("stats", ["str"], [input("mod")]),
			computed("a", ref("stats.$(pick).mod")),
		);

		const { schema, refs } = renameRow(before, 1, "str", "might");

		expect(at(schema, 0, "values")).toEqual(["str", "might"]);
		expect(refs?.missed).toMatchObject([{ name: "pick" }]);
	});

	it("renames a row template's select once, however many refs use it", () => {
		const before = layout(input("str"), {
			type: "repeater",
			name: "rows",
			content: [
				select("pick", ["str"]),
				computed("a", ref("$($row.pick)")),
				computed("b", ref("$($row.pick)")),
			],
		});

		const { schema, refs } = rename(before, ["elements", 0], "might");

		expect(at(schema, 1, "content", 0, "values")).toEqual(["might"]);
		expect(refs?.updated).toBe(1);
	});

	it("renames the loop item values that spell a field", () => {
		const before = layout(input("str"), {
			type: "loop",
			items: [{ stat: "str" }, { stat: "dex" }, { stat: "str" }],
			content: [computed("a", ref("$($item.stat)"))],
		});

		const { schema, refs } = rename(before, ["elements", 0], "might");

		expect(at(schema, 1, "items")).toEqual([
			{ stat: "might" },
			{ stat: "dex" },
			{ stat: "might" },
		]);
		expect(refs).toMatchObject({ updated: 2, options: false });
	});

	it("renames loop item values spelled under two keys", () => {
		const before = layout(input("str"), {
			type: "loop",
			items: [{ a: "str", b: "str" }],
			content: [computed("x", ref("$($item.a)")), computed("y", ref("$($item.b)"))],
		});

		const { schema } = rename(before, ["elements", 0], "might");

		expect(at(schema, 1, "items")).toEqual([{ a: "might", b: "might" }]);
	});

	const typed = layout(
		input("typed"),
		grid("stats", ["str"], [input("mod"), input("score")]),
		computed("a", ref("stats.$(typed).mod")),
	);

	it("follows what comes before free text", () => {
		const { schema, refs } = rename(typed, ["elements", 1], "abilities");

		expect(at(schema, 2, "formula")).toEqual(ref("abilities.$(typed).mod"));
		expect(refs).toMatchObject({ updated: 1, missed: [] });
	});

	it("reports free text that could be spelling the renamed cell or row", () => {
		const cell = rename(typed, ["elements", 1, "template", 0], "bonus");
		const row = renameRow(typed, 1, "str", "might");

		expect(cell.refs?.missed).toMatchObject([{ name: "a" }]);
		expect(row.refs?.missed).toMatchObject([{ name: "a" }]);
	});

	it("stays quiet about free text that can't reach the renamed cell", () => {
		const { refs } = rename(typed, ["elements", 1, "template", 1], "total");

		expect(refs).toBeUndefined();
	});

	it("reports a ref that spells more paths than can be checked", () => {
		const values = Array.from({ length: 101 }, (_, i) => `v${i}`);
		const before = layout(
			select("pick", values),
			input("hp"),
			computed("a", ref("hp.$(pick).$(pick)")),
		);

		const { refs } = rename(before, ["elements", 1], "health");

		expect(refs?.missed).toMatchObject([{ name: "a" }]);
	});
});

describe.each(["sheet_templates/dnd5.json", "test_sheet_layout.json"])("%s", (file) => {
	const schema = JSON.parse(
		readFileSync(resolve(process.cwd(), "..", "cli", "data", file), "utf8"),
	) as SheetSchema;

	const nodes: { node: Record<string, unknown>; path: NodePath }[] = [];
	const collect = (list: unknown, listPath: NodePath) => {
		if (!Array.isArray(list)) return;
		list.forEach((node, i) => {
			const path = [...listPath, i];
			nodes.push({ node, path });
			for (const slot of ["header", "content", "template"]) {
				collect(node[slot], [...path, slot]);
			}
		});
	};
	collect(schema.elements, ["elements"]);

	/** Every ref that resolves, with the node holding it. */
	const resolving = (layout: SheetSchema) => {
		const found: string[] = [];
		for (const { path } of nodes) {
			const node = getNode(layout, path) as unknown as Record<string, unknown>;
			const walk = (value: unknown, key: "formula" | "roll" | "label_roll") => {
				if (typeof value === "string" && key !== "formula") {
					for (const part of parseTemplate(value)) {
						if ("ref" in part) check(part.ref, key);
					}
					return;
				}
				if (typeof value !== "object" || value === null) return;
				for (const [name, child] of Object.entries(value)) {
					if (name === "ref" || name === "set") check(child as string, key);
					else walk(child, key);
				}
			};
			const check = (path_: string, key: "formula" | "roll" | "label_roll") => {
				const context = refContext(layout, path, key);
				if (refProblem(path_, context) === null) found.push(pathKey(path));
			};
			for (const key of ["formula", "class_when", "style_when", "count"]) {
				walk(node[key], "formula");
			}
			walk(node.on_click, "formula");
			walk(node.roll, "roll");
			walk(node.label_roll, "label_roll");
		}
		return found;
	};
	const before = resolving(schema);

	it("keeps every ref resolving through any one rename", () => {
		const broken: string[] = [];
		const reported: string[] = [];
		let updated = 0;
		const check = (label: string, result: ReturnType<typeof setKey>) => {
			updated += result.refs?.updated ?? 0;
			if (result.refs?.missed.length) reported.push(label);
			else if (resolving(result.schema).length !== before.length) {
				broken.push(label);
			}
		};
		for (const { node, path } of nodes) {
			if (typeof node.name === "string") {
				check(`${pathKey(path)} name`, setKey(schema, path, "name", `${node.name}_x`));
			}
			if (node.type === "grid_row") {
				check(`${pathKey(path)} key`, setKey(schema, path, "key", `${node.key}_x`));
			}
			if (node.type === "template_grid") {
				const items = node.items as { key: string }[];
				items.forEach((item, i) => {
					const next = setIn(items, [i, "key"], `${item.key}_x`);
					check(`${pathKey(path)} ${item.key}`, setKey(schema, path, "items", next));
				});
			}
		}

		expect(before.length).toBeGreaterThan(0);
		expect(updated).toBeGreaterThan(0);
		expect(broken).toEqual([]);
		expect(reported).toEqual([]);
	});
});
