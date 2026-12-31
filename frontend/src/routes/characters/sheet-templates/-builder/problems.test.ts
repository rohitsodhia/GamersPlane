import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Layout } from "./paths";
import { findProblems, type Problem } from "./problems";

const NAME = { type: "input", name: "name" };
const NOTES = { type: "textarea", name: "notes" };

const layoutOf = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as unknown as Layout;

/** A layout with the required fields first, so `elements[2]` is the first of `nodes`. */
const sheet = (...nodes: unknown[]) => layoutOf(NAME, NOTES, ...nodes);

const input = (name: string) => ({ type: "input", name });
const computed = (name: string, formula: unknown) => ({
	type: "text",
	name,
	formula,
});

/** `"2.content.0: message"` for each problem at `level`. */
function problems(layout: Layout, level: Problem["level"] = "error") {
	return findProblems(layout)
		.filter((problem) => problem.level === level)
		.map(
			({ path, message }) => `${path?.slice(1).join(".") ?? "template"}: ${message}`,
		);
}

const at = (layout: Layout) =>
	problems(layout).map((line) => line.slice(0, line.indexOf(":")));

describe("names, options, and keys", () => {
	it("asks for a name on value blocks only", () => {
		expect(
			problems(
				sheet(
					{ type: "checkbox" },
					{ type: "repeater", content: [] },
					{ type: "grid", content: [] },
					{ type: "text", formula: 1 },
					{ type: "text", text: "hi" },
					{ type: "collapsible", content: [] },
				),
			),
		).toEqual([
			"2: This field needs a name.",
			"3: This repeater needs a name.",
			"4: This table needs a name.",
			"5: This calculated field needs a name.",
		]);
	});

	it("refuses an invalid name on any block, including ones that need none", () => {
		expect(problems(sheet({ type: "collapsible", name: "a b", content: [] }))).toEqual([
			expect.stringContaining(`2: "a b" can't be a name.`),
		]);
	});

	it("needs options on a select, though an empty list will do", () => {
		expect(
			problems(
				sheet({ type: "select", name: "a" }, { type: "select", name: "b", values: [] }),
			),
		).toEqual(["2: This select needs a list of options."]);
	});

	it("reports missing, invalid, and repeated grid row keys on the rows", () => {
		const row = (key?: string) => ({ type: "grid_row", key, content: [] });
		expect(
			at(
				sheet({
					type: "grid",
					name: "g",
					content: [row(" "), row("a-b"), row("x"), row("x")],
				}),
			),
		).toEqual(["2.content.0", "2.content.1", "2.content.2", "2.content.3"]);
	});

	it("reports a blank key on a row outside any grid", () => {
		expect(problems(sheet({ type: "grid_row", key: "", content: [] }))).toEqual([
			"2: This row needs a key.",
		]);
	});

	it("reports a template grid's item keys by item number", () => {
		const items = [{}, { key: "a-b" }, { key: "x" }, { key: "x" }];
		expect(
			problems(sheet({ type: "template_grid", name: "g", items, template: [] })),
		).toEqual([
			"2: Item 1 needs a key.",
			expect.stringContaining(`2: Item 2: "a-b" can't be a key.`),
			expect.stringContaining(`2: Items 3 and 4 use the same key, "x".`),
		]);
	});

	it("checks the keys of a loop's items", () => {
		expect(
			problems(sheet({ type: "loop", items: [{ "max-hp": 1 }], content: [] })),
		).toEqual([expect.stringContaining(`Item 1: "max-hp" can't be a key.`)]);
	});
});

describe("suggestion lists", () => {
	const field = (name: string, extra: object) => ({ ...input(name), ...extra });
	const layout = sheet(
		field("a", { autocomplete: "skills" }),
		field("b", { autocomplete: "feats" }),
		field("c", { autocomplete: "Skills" }),
		field("d", { autocomplete: "skills", value_type: "int" }),
		{ type: "textarea", name: "e", autocomplete: "skills" },
	);

	it("reports what publishing refuses", () => {
		const found = findProblems(layout, [{ key: "skills", label: "Skills" }]).map(
			({ path, message }) => `${path?.[1]}: ${message}`,
		);

		expect(found).toEqual([
			'3: This system has no suggestion list "feats".',
			expect.stringContaining(`4: "Skills" can't be a suggestion list key.`),
			"5: A whole number field can't have suggestions.",
			"6: Only a text field can have suggestions.",
		]);
	});

	it("calls no list missing before the lists have loaded", () => {
		expect(at(layout)).toEqual(["4", "5", "6"]);
	});
});

describe("repeated names in one scope", () => {
	it("marks every block, through transparent containers and headers", () => {
		expect(
			at(
				sheet(
					input("hp"),
					{ type: "loop", count: 1, content: [computed("hp", 1)] },
					{ type: "repeater", name: "r", header: [input("hp")], content: [] },
					{
						type: "grid",
						name: "g",
						content: [{ type: "grid_header", content: [input("hp")] }],
					},
					{
						type: "template_grid",
						name: "t",
						items: [],
						header: [input("hp")],
						template: [],
					},
				),
			),
		).toEqual([
			"2",
			"3.content.0",
			"4.header.0",
			"5.content.0.content.0",
			"6.header.0",
		]);
	});

	it("keeps row scopes apart from each other and from collapsibles", () => {
		const repeater = (name: string) => ({
			type: "repeater",
			name,
			content: [input("hp")],
		});
		expect(
			problems(
				sheet(
					input("hp"),
					repeater("a"),
					repeater("b"),
					{ type: "collapsible", name: "hp", content: [] },
					{
						type: "grid",
						name: "g",
						content: [
							{ type: "grid_row", key: "x", content: [input("hp")] },
							{ type: "grid_row", key: "y", content: [input("hp")] },
						],
					},
				),
			),
		).toEqual([]);
	});

	it.each([
		[
			"a template grid's template",
			{
				type: "template_grid",
				name: "g",
				items: [],
				template: [input("a"), input("a")],
			},
			["2.template.0", "2.template.1"],
		],
		[
			"a grid row",
			{
				type: "grid",
				name: "g",
				content: [{ type: "grid_row", key: "x", content: [input("a"), input("a")] }],
			},
			["2.content.0.content.0", "2.content.0.content.1"],
		],
	])("finds them inside %s", (_, node, paths) => {
		expect(at(sheet(node))).toEqual(paths);
	});
});

describe("required fields", () => {
	it("puts missing fields first, against the whole template", () => {
		expect(at(layoutOf(input("a-b")))).toEqual(["template", "template", "0"]);
	});

	it("gives a repeated required field one problem per block", () => {
		const lines = problems(layoutOf(NAME, NAME, NOTES));

		expect(lines).toHaveLength(2);
		expect(lines[0]).toContain("only one Name field");
	});

	it("reports a wrong type on the block, not as a missing field", () => {
		expect(problems(layoutOf(input("notes"), NAME))).toEqual([
			`0: The name "notes" is only for the Notes field, a textarea.`,
		]);
	});

	it("still marks a same-named field that the required check doesn't count", () => {
		expect(
			at(sheet({ type: "repeater", name: "r", header: [NAME], content: [] })),
		).toEqual(["0", "2.header.0"]);
	});
});

describe("refs and formulas", () => {
	const ref = (name: string) => ({ ref: name });

	it("checks every place a ref can be written", () => {
		const nodes = [
			computed("a", ref("gone")),
			{ type: "text", class_when: { big: ref("gone") } },
			{ type: "text", style_when: [{ when: ref("gone"), styles: {} }] },
			{ type: "label", roll: { dice: "1d20+${gone}", reason: "${gone}" } },
			{ type: "button", on_click: { set: "gone", to: ref("gone") } },
			{ type: "loop", count: ref("gone"), content: [] },
			{
				type: "template_grid",
				name: "g",
				items: [],
				template: [],
				label_roll: { dice: "${gone}" },
			},
		];

		expect(at(sheet(...nodes))).toEqual(["2", "3", "4", "5", "5", "6", "6", "7", "8"]);
	});

	it("reads a row from inside it, including for its row label roll", () => {
		expect(
			problems(
				sheet({
					type: "template_grid",
					name: "g",
					items: [{ key: "x" }],
					label_roll: { dice: "1d20+${$row.mod}" },
					header: [computed("h", ref("$row.mod"))],
					template: [input("mod")],
				}),
			),
		).toEqual([expect.stringContaining("2.header.0: Formula:")]);
	});

	it("gives a row outside any grid no row to read", () => {
		expect(
			problems(
				sheet({
					type: "grid_row",
					key: "x",
					content: [input("mod"), computed("total", ref("$row.mod"))],
				}),
			),
		).toEqual([expect.stringContaining("'$row' is only available inside")]);
	});

	it("reads a loop's items from its own styling but not its count", () => {
		expect(
			problems(
				sheet(
					{
						type: "loop",
						items: [{ v: 1 }],
						class_when: { big: ref("$item.v"), small: ref("$item.gone") },
						count: ref("gone"),
						content: [],
					},
					{ type: "loop", count: ref("$index"), content: [] },
				),
			),
		).toEqual([
			expect.stringContaining(`2: Condition for class "small": "$item.gone"`),
			expect.stringContaining(`3: Count: "$index" doesn't resolve`),
		]);
	});

	it("won't let a button set a loop value", () => {
		expect(
			problems(
				sheet({
					type: "loop",
					count: 1,
					content: [{ type: "button", on_click: { set: "$index", to: 1 } }],
				}),
			),
		).toEqual([expect.stringContaining("can only set a field")]);
	});

	it("ignores what the renderer doesn't draw", () => {
		const bad = { class_when: { big: ref("gone") } };
		expect(
			problems(
				sheet({
					type: "grid",
					name: "g",
					content: [
						{ type: "grid_header", content: [], ...bad },
						{ type: "grid_row", key: "x", content: [], ...bad },
						computed("stray", ref("gone")),
					],
				}),
			),
		).toEqual([]);
	});

	it.each([
		["a string", "1", "must be a number"],
		["an unknown operator", { op: "^", args: [] }, `unknown operator "^"`],
		["no args list", { op: "+" }, "needs a list of arguments"],
		["too few args", { op: "+", args: [1] }, `"+" takes 2 arguments, not 1`],
		["a bad nested arg", { op: "abs", args: [null] }, "must be a number"],
		["a ref that isn't text", { ref: 5 }, "a ref must be text"],
	])("refuses a formula with %s", (_, formula, message) => {
		expect(problems(sheet(computed("a", formula)))).toEqual([
			expect.stringContaining(message),
		]);
	});

	it("refuses a dynamic ref with too many paths to check", () => {
		const values = Array.from({ length: 101 }, (_, i) => `v${i}`);
		const node = computed("a", ref("$(pick).$(pick)"));

		expect(problems(sheet({ type: "select", name: "pick", values }, node))).toEqual([
			expect.stringContaining("at most 10,000"),
		]);
	});

	it("refuses dice and reason templates that can't be parsed or rolled", () => {
		expect(
			problems(sheet({ type: "label", roll: { dice: "1d1", reason: "${" } })),
		).toEqual([
			expect.stringContaining("2: Roll dice:"),
			expect.stringContaining("2: Roll reason:"),
		]);
	});
});

describe("warnings", () => {
	it("marks each field of a formula cycle", () => {
		const layout = sheet(
			computed("a", { ref: "b" }),
			computed("b", { ref: "a" }),
			computed("c", { ref: "a" }),
		);

		expect(problems(layout, "warning")).toEqual([
			expect.stringContaining("2: This formula reads its own result (a, b, a)"),
			expect.stringContaining("3: This formula reads its own result (b, a, b)"),
		]);
		expect(problems(layout)).toEqual([]);
	});

	it("pairs a toggle with a collapsible in its own value scope only", () => {
		const toggle = (target: string) => ({ type: "collapsible-toggle", target });
		const region = { type: "collapsible", name: "more", content: [] };

		expect(
			problems(
				sheet(
					toggle("more"),
					{ type: "section", content: [region] },
					{ type: "repeater", name: "r", content: [toggle("more")] },
					{ type: "collapsible-toggle" },
				),
				"warning",
			),
		).toEqual([
			expect.stringContaining(`4.content.0: There's no collapsible`),
			"5: This toggle has no collapsible to open.",
		]);
	});

	it("says conditions on a table row do nothing", () => {
		const row = {
			type: "grid_row",
			key: "x",
			content: [],
			style_when: [{ when: true, styles: {} }],
		};

		expect(
			problems(sheet({ type: "grid", name: "g", content: [row] }), "warning"),
		).toEqual([expect.stringContaining("2.content.0: Conditional styles")]);
	});
});

describe("layouts it can't fully read", () => {
	it.each([
		["null", null],
		[
			"values that can't become text",
			{
				elements: [
					{ type: "text", name: "a", formula: { op: { toString: 1 } } },
					{
						type: "grid",
						name: "g",
						content: [
							{
								type: "grid_row",
								key: { toString: 1 },
								content: [{ type: "text", name: "b", formula: { ref: "$row.b" } }],
							},
						],
					},
				],
			},
		],
		[
			"wrong types everywhere",
			{
				elements: [
					null,
					5,
					{ type: 7, name: 7, content: 7, roll: 7, class_when: 7 },
					{ type: "grid", content: [null, { type: "grid_row", key: 4 }] },
					{ type: "template_grid", items: 3, template: {}, label_roll: [] },
					{ type: "loop", items: [null], style_when: [null], content: null },
					{ type: "button", on_click: { set: 5 } },
					{ type: "text", formula: { ref: 5 } },
					{ type: "select", values: 5, roll: { dice: 5, reason: 5 } },
				],
			},
		],
	])("doesn't throw on %s", (_, layout) => {
		expect(() => findProblems(layout as unknown as Layout)).not.toThrow();
	});
});

describe("known-good layouts", () => {
	it.each([
		"cli/data/sheet_templates/dnd5.json",
		"api/src/app/sheet_templates/default_layout.json",
	])("finds nothing wrong with %s", (path) => {
		const file = resolve(process.cwd(), "..", path);

		expect(findProblems(JSON.parse(readFileSync(file, "utf8")))).toEqual([]);
	});
});
