import { describe, expect, it } from "vitest";
import type { SheetElement, SheetSchema } from "../-components/types";
import {
	keyError,
	nameError,
	namesInScope,
	nextFreeName,
	renameCollisions,
	uniqueName,
	uniqueRowKey,
} from "./names";

const layout = {
	schema_version: 1,
	elements: [
		{ type: "input", name: "str" },
		{
			type: "section",
			content: [
				{ type: "input", name: "dex" },
				{
					type: "collapsible",
					name: "gm",
					content: [{ type: "checkbox", name: "secret" }],
				},
			],
		},
		{
			type: "repeater",
			name: "items",
			header: [{ type: "text", name: "total", formula: 1 }],
			content: [{ type: "input", name: "qty" }],
		},
		{
			type: "template_grid",
			name: "stats",
			items: [{ key: "a", label: "A" }],
			header: [{ type: "text", name: "hdr_sum", formula: 1 }],
			template: [{ type: "input", name: "score" }],
		},
		{
			type: "grid",
			name: "defenses",
			content: [
				{ type: "grid_header", content: [{ type: "text", name: "hdr", formula: 1 }] },
				{ type: "grid_row", key: "ac", content: [{ type: "input", name: "value" }] },
			],
		},
	],
} as SheetSchema;

describe("nameError", () => {
	it("accepts letters, digits, and underscores after a leading letter", () => {
		expect(nameError("Hp_2")).toBeNull();
	});

	it.each([
		["hit-points", "Use only letters, numbers, and underscores."],
		["2d", "Start the name with a letter."],
		["_hp", "Start the name with a letter."],
		["true", '"true" is reserved'],
		["false", '"false" is reserved'],
	])("refuses %j", (raw, message) => {
		expect(nameError(raw)).toContain(message);
	});
});

describe("keyError", () => {
	it("lets a key start with a digit or be a reserved word, but not hold a hyphen", () => {
		expect(keyError("1")).toBeNull();
		expect(keyError("true")).toBeNull();
		expect(keyError("a-b")).toBe("Use only letters, numbers, and underscores.");
	});
});

describe("nextFreeName", () => {
	it("returns the base when free and numbers from _2 otherwise", () => {
		expect(nextFreeName("str", new Set())).toBe("str");
		expect(nextFreeName("str", new Set(["str"]))).toBe("str_2");
		expect(nextFreeName("str", new Set(["str", "str_2"]))).toBe("str_3");
	});

	it("counts on from an already numbered name instead of stacking suffixes", () => {
		expect(nextFreeName("str_2", new Set(["str", "str_2"]))).toBe("str_3");
	});
});

describe("namesInScope", () => {
	it("collects root names through transparent containers, including collapsibles, and the repeater and grid names, but not their rows", () => {
		expect([...namesInScope(layout, null, "elements")].sort()).toEqual(
			[
				"defenses",
				"dex",
				"gm",
				"hdr",
				"hdr_sum",
				"items",
				"secret",
				"stats",
				"str",
				"total",
			].sort(),
		);
	});

	it("treats a repeater's template as its own scope", () => {
		expect([...namesInScope(layout, ["elements", 2], "content")]).toEqual(["qty"]);
	});

	it("keeps a repeater's header in the enclosing scope", () => {
		expect(namesInScope(layout, ["elements", 2], "header").has("str")).toBe(true);
	});

	it("treats a template grid's template and a grid_row as their own scopes", () => {
		expect([...namesInScope(layout, ["elements", 3], "template")]).toEqual(["score"]);
		expect([...namesInScope(layout, ["elements", 4, "content", 1], "content")]).toEqual(
			["value"],
		);
	});

	it("is empty for a slot whose list doesn't exist yet in an empty layout", () => {
		expect(namesInScope({}, null, "elements").size).toBe(0);
	});
});

describe("uniqueName", () => {
	it("avoids a root name", () => {
		expect(uniqueName(layout, null, "elements", "str")).toBe("str_2");
	});

	it("allows a name that only exists in another scope", () => {
		expect(uniqueName(layout, ["elements", 2], "content", "str")).toBe("str");
		expect(uniqueName(layout, null, "elements", "qty")).toBe("qty");
	});

	it("resolves a nested container's slot to the enclosing scope", () => {
		expect(uniqueName(layout, ["elements", 1], "content", "str")).toBe("str_2");
	});
});

describe("renameCollisions", () => {
	it("renames the second of two moved fields, but not a collapsible sharing the name", () => {
		const nodes = [
			{ type: "input", name: "hp" },
			{ type: "collapsible", name: "hp", content: [] },
			{ type: "input", name: "hp" },
		] as SheetElement[];

		expect(renameCollisions(nodes, new Set())).toEqual([{ from: "hp", to: "hp_2" }]);
		expect(nodes.map((node) => (node as { name: string }).name)).toEqual([
			"hp",
			"hp",
			"hp_2",
		]);
	});
});

describe("uniqueRowKey", () => {
	const row = (key: string) => ({ type: "grid_row", key, content: [] }) as SheetElement;

	it("starts at row_1 and skips the keys the grid's rows use", () => {
		expect(uniqueRowKey([])).toBe("row_1");
		expect(uniqueRowKey([row("row_1"), row("row_3")])).toBe("row_2");
		expect(uniqueRowKey([row("row_1"), row("row_2")])).toBe("row_3");
	});

	it("ignores a header and cells whose names look like row keys", () => {
		const header = { type: "grid_header", content: [] } as SheetElement;
		const input = { type: "input", name: "row_1" } as SheetElement;
		expect(uniqueRowKey([header, input])).toBe("row_1");
	});
});
