import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { NodePath } from "../-components/node-path";
import { parseTemplate } from "../-components/roll";
import type { SheetSchema } from "../-components/types";
import { availableRefs, refContext, refProblem } from "./field-refs";

const roll = { dice: "1d20" };

const SHEET = {
	schema_version: 1,
	elements: [
		{
			type: "group",
			content: [
				{ type: "label", text: "Hit Points" },
				{ type: "input", name: "hp" },
			],
		},
		{ type: "select", name: "pick", values: ["str", { value: "dex", label: "Dex" }] },
		{ type: "select", name: "stray", values: ["str", "luck"] },
		{ type: "checkbox", name: "inspired" },
		{
			type: "template_grid",
			name: "abilities",
			items: [
				{ key: "str", label: "Strength" },
				{ key: "dex", label: "Dexterity" },
			],
			template: [{ type: "input", name: "mod" }],
		},
		{
			type: "repeater",
			name: "attacks",
			content: [
				{ type: "input", name: "bonus" },
				{ type: "label", text: "Attack", roll },
				{
					type: "grid",
					name: "ranges",
					content: [
						{
							type: "grid_row",
							key: "near",
							content: [
								{ type: "input", name: "feet" },
								{ type: "label", text: "Near", roll },
							],
						},
					],
				},
			],
		},
		{
			type: "loop",
			items: [{ sides: 6, stat: "str" }, { sides: 8 }],
			content: [{ type: "label", text: "Die", roll }],
		},
		{ type: "loop", count: 2, content: [{ type: "label", text: "Tick", roll }] },
		{ type: "text", name: "total", formula: 1 },
		{ type: "select", name: "blank", values: [""] },
	],
} as unknown as SheetSchema;

const TOP: NodePath = ["elements", 0];
const ROW: NodePath = ["elements", 5, "content", 1];
const NESTED: NodePath = [
	...["elements", 5, "content", 2],
	...["content", 0, "content", 1],
];
const ITEMS_LOOP: NodePath = ["elements", 6, "content", 0];
const COUNT_LOOP: NodePath = ["elements", 7, "content", 0];

const problemAt = (path: NodePath, ref: string) =>
	refProblem(ref, refContext(SHEET, path, "roll"));

const offered = (path: NodePath, key: "roll" | "label_roll" = "roll") =>
	Object.fromEntries(
		availableRefs(refContext(SHEET, path, key)).map((group) => [
			group.id,
			group.fields.map((field) => field.ref),
		]),
	);

const SHEET_REFS = [
	"hp",
	"pick",
	"stray",
	"inspired",
	"abilities.str.mod",
	"abilities.dex.mod",
	"total",
	"blank",
];

describe("availableRefs", () => {
	it("offers only sheet fields at the root, never a repeater's rows", () => {
		expect(offered(TOP)).toEqual({ sheet: SHEET_REFS });
	});

	it("labels a group's input when the group also has a calculated field", () => {
		const layout = {
			schema_version: 1,
			elements: [
				{
					type: "group",
					content: [
						{ type: "label", text: "Strength" },
						{ type: "input", name: "str" },
						{ type: "text", name: "mod", formula: 1 },
					],
				},
			],
		} as unknown as SheetSchema;

		const [{ fields }] = availableRefs(refContext(layout, TOP, "roll"));

		expect(fields.map((field) => [field.ref, field.label])).toEqual([
			["str", "Strength"],
			["mod", undefined],
		]);
	});

	it("offers the repeater row, including a grid nested in it", () => {
		expect(offered(ROW)).toEqual({
			row: ["$row.bonus", "$row.ranges.near.feet"],
			sheet: SHEET_REFS,
		});
	});

	it("offers the innermost row from a nested grid", () => {
		expect(offered(NESTED).row).toEqual(["$row.feet"]);
	});

	it("offers the loop's index and item keys", () => {
		expect(offered(ITEMS_LOOP).loop).toEqual(["$index", "$item.sides", "$item.stat"]);
		expect(offered(COUNT_LOOP).loop).toEqual(["$index"]);
	});

	it("treats a Templated Table's template as the row of its label_roll", () => {
		const grid: NodePath = ["elements", 4];
		expect(offered(grid, "label_roll").row).toEqual(["$row.mod"]);
		expect(offered(grid).row).toBeUndefined();
	});

	it("labels a field from its group and a grid field from its row", () => {
		const sheet = availableRefs(refContext(SHEET, TOP, "roll"))[0].fields;
		const labels = new Map(sheet.map((field) => [field.ref, field.label]));
		expect(labels.get("hp")).toBe("Hit Points");
		expect(labels.get("abilities.str.mod")).toBe("Strength");
		expect(labels.get("pick")).toBeUndefined();
	});
});

describe("refProblem", () => {
	it.each([
		[TOP, "hp"],
		[TOP, "abilities.str.mod"],
		[TOP, "abilities.$(pick).mod"],
		[TOP, "abilities.$(hp).mod"],
		[ROW, "$row.bonus"],
		[ROW, "$row.ranges.near.feet"],
		[ITEMS_LOOP, "$index"],
		[ITEMS_LOOP, "$item.sides"],
		[ITEMS_LOOP, "abilities.$($item.stat).mod"],
	] as const)("resolves %j %s", (path, ref) => {
		expect(problemAt(path, ref)).toBeNull();
	});

	it.each([
		[TOP, "nope", "no field named 'nope' at the template root"],
		[TOP, "$row.bonus", "only available inside"],
		[TOP, "$index", "only available inside a loop"],
		[TOP, "$foo.x", "isn't a known"],
		[TOP, "hp.x", "not a grid"],
		[TOP, "attacks.bonus", "is a repeater"],
		[TOP, "abilities", "is a grid"],
		[TOP, "abilities.str", "is a grid row"],
		[TOP, "abilities.con.mod", "no row 'con'"],
		[TOP, "abilities.$(stray).mod", "when 'stray' is 'luck'"],
		[TOP, "abilities.$(inspired).mod", "is a checkbox"],
		[TOP, "abilities.$(pick)x.mod", "whole segment"],
		[ROW, "bonus", "use '$row.bonus'"],
		[ITEMS_LOOP, "$item.nope", "'nope' key"],
		[COUNT_LOOP, "$item.sides", "uses 'count'"],
		[ROW, "$row", "name a field after '$row'"],
		[ITEMS_LOOP, "$item", "name a key after '$item'"],
		[TOP, "abilities.$(pick", "never closed"],
		[TOP, "abilities.$().mod", "'$()' is empty"],
		[TOP, "$(a.$(b))", "can't be nested"],
		[COUNT_LOOP, "$($index)", "'$index' is a number"],
		[TOP, "abilities.$(total).mod", "'total' is a computed value"],
		[TOP, "abilities.$(blank).mod", "'blank' has no options"],
		[ITEMS_LOOP, "abilities.$($item.sides).mod", "no 'sides' in the enclosing loop"],
	] as const)("explains %j %s", (path, ref, message) => {
		expect(problemAt(path, ref)).toContain(message);
	});
});

/** Every ref a formula reads. */
const formulaRefs = (expr: unknown): string[] => {
	if (typeof expr !== "object" || expr === null) return [];
	const { ref, args } = expr as { ref?: string; args?: unknown[] };
	return ref !== undefined ? [ref] : (args ?? []).flatMap(formulaRefs);
};

describe("seed templates", () => {
	const dir = resolve(process.cwd(), "..", "cli", "data");
	const files = [
		...readdirSync(resolve(dir, "sheet_templates"))
			.filter((file) => file.endsWith(".json"))
			.map((file) => `sheet_templates/${file}`),
		"test_sheet_layout.json",
	];

	it.each(files)("%s: every formula and roll ref resolves", (file) => {
		const schema = JSON.parse(readFileSync(resolve(dir, file), "utf8")) as SheetSchema;
		const broken: string[] = [];
		const checked = { formula: 0, roll: 0 };
		const check = (
			kind: keyof typeof checked,
			refs: string[],
			path: NodePath,
			key: Parameters<typeof refContext>[2],
		) => {
			for (const ref of refs) {
				checked[kind]++;
				if (refProblem(ref, refContext(schema, path, key))) {
					broken.push(`${path.join(".")}: ${ref}`);
				}
			}
		};
		const visit = (list: unknown, path: NodePath) => {
			if (!Array.isArray(list)) return;
			list.forEach((node, i) => {
				const here = [...path, i];
				for (const key of ["roll", "label_roll"] as const) {
					const refs = [node[key]?.dice, node[key]?.reason].flatMap((template) =>
						parseTemplate(template ?? "").flatMap((part) =>
							"ref" in part ? [part.ref] : [],
						),
					);
					check("roll", refs, here, key);
				}
				// A loop's styling is evaluated inside it, and its `count` outside.
				const styled = node.type === "loop" ? [...here, "content", 0] : here;
				const whens = [
					...Object.values(node.class_when ?? {}),
					...(node.style_when ?? []).map((rule: { when: unknown }) => rule.when),
				];
				check("formula", whens.flatMap(formulaRefs), styled, "formula");
				const { set, to } = node.on_click ?? {};
				check(
					"formula",
					[
						...[node.formula, node.count, to].flatMap(formulaRefs),
						...(set === undefined ? [] : [set]),
					],
					here,
					"formula",
				);
				for (const slot of ["content", "header", "template"]) {
					visit(node[slot], [...here, slot]);
				}
			});
		};
		visit(schema.elements, ["elements"]);
		expect(broken).toEqual([]);
		// A sheet with no formulas or rolls has nothing to find.
		const source = JSON.stringify(schema);
		expect(checked.formula > 0).toBe(source.includes('"formula"'));
		expect(checked.roll > 0).toBe(source.includes('"dice"'));
	});
});
