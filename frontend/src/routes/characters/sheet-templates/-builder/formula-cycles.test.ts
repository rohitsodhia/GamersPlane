import { describe, expect, it } from "vitest";
import { parseFormula } from "../-components/formula-text";
import type { NodePath } from "../-components/node-path";
import type { SheetSchema } from "../-components/types";
import { formulaCycle } from "./formula-cycles";

const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

function tree(text: string) {
	const parsed = parseFormula(text);
	if ("error" in parsed) throw new Error(parsed.error);
	return parsed.expr;
}

const calc = (name: string, formula = "0") => ({
	type: "text",
	name,
	formula: tree(formula),
});

const FIRST: NodePath = ["elements", 0];
const cycle = (schema: SheetSchema, text: string, path: NodePath = FIRST) =>
	formulaCycle(schema, path, tree(text));

describe("formulaCycle", () => {
	it("finds a formula that reads itself, even in a branch not taken", () => {
		const schema = layout(calc("total"));

		expect(cycle(schema, "if(false, total, 0)")).toEqual(["total", "total"]);
	});

	it("names the path through other calculated fields", () => {
		const schema = layout(
			calc("total"),
			calc("bonus", "half + 1"),
			calc("half", "total / 2"),
		);

		expect(cycle(schema, "bonus")).toEqual(["total", "bonus", "half", "total"]);
	});

	it("passes fields that share a dependency, and a loop elsewhere on the sheet", () => {
		const schema = layout(
			calc("total"),
			calc("a", "base"),
			calc("b", "base"),
			calc("base", "hp"),
			{ type: "input", name: "hp" },
			calc("x", "y"),
			calc("y", "x"),
		);

		expect(cycle(schema, "a + b + x")).toBeNull();
	});

	it("follows every option of a $(…) ref", () => {
		const row = (key: string, formula: string) => ({
			type: "grid_row",
			key,
			content: [calc("mod", formula)],
		});
		const schema = layout(
			calc("total"),
			{ type: "select", name: "stat", values: ["str", "dex"] },
			{ type: "grid", name: "stats", content: [row("str", "1"), row("dex", "total")] },
		);

		expect(cycle(schema, "stats.$(stat).mod")).toEqual(["total", "dex.mod", "total"]);
	});

	it("reads $row from the row each field in the chain is in", () => {
		const schema = layout(calc("total"), {
			type: "grid",
			name: "stats",
			content: [
				{
					type: "grid_row",
					key: "str",
					content: [calc("mod", "total"), calc("save", "$row.mod + 2")],
				},
			],
		});

		expect(cycle(schema, "stats.str.save")).toEqual([
			"total",
			"str.save",
			"str.mod",
			"total",
		]);
	});
});
