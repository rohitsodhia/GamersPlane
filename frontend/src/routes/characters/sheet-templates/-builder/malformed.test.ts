import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { findMalformed } from "./malformed";

const TEMPLATES_DIR = resolve(process.cwd(), "..", "cli", "data", "sheet_templates");
const seedFiles = readdirSync(TEMPLATES_DIR).filter((name) => name.endsWith(".json"));

const layout = (...elements: unknown[]) => ({ schema_version: 1, elements });
const section = (...content: unknown[]) => ({ type: "section", content });

describe("findMalformed", () => {
	it.each([
		[
			"a null among a section's blocks",
			layout(section({ type: "header" }, section(), null)),
			{ path: "elements[0].content[2]", expected: "object" },
		],
		[
			"a list where a block should be",
			layout({ type: "repeater", name: "r", content: [], header: [[]] }),
			{ path: "elements[0].header[0]", expected: "object" },
		],
		[
			"a child key that isn't a list",
			layout({ type: "template_grid", name: "g", template: {} }),
			{ path: "elements[0].template", expected: "list" },
		],
		[
			"a table row with no cells",
			layout({ type: "grid", name: "g", content: [{ type: "grid_row", key: "a" }] }),
			{ path: "elements[0].content[0].content", expected: "list" },
		],
		[
			"a repeater with no row template",
			layout({ type: "repeater", name: "r" }),
			{ path: "elements[0].content", expected: "list" },
		],
		[
			"table items that aren't a list",
			layout({ type: "template_grid", name: "g", items: "a" }),
			{ path: "elements[0].items", expected: "list" },
		],
		[
			"a table item that isn't an object",
			layout({ type: "template_grid", name: "g", items: [{ key: "a" }, null] }),
			{ path: "elements[0].items[1]", expected: "object" },
		],
	])("finds %s", (_case, doc, found) => {
		expect(findMalformed(doc)).toEqual(found);
	});

	it.each([
		["elements that isn't a list", { elements: {} }],
		["a loop's free-form items", layout({ type: "loop", items: [1], content: [] })],
	])("accepts %s", (_case, doc) => {
		expect(findMalformed(doc)).toBeNull();
	});

	it.each(seedFiles)("accepts the seed template %s", (file) => {
		const seed = JSON.parse(readFileSync(resolve(TEMPLATES_DIR, file), "utf8"));
		expect(findMalformed(seed)).toBeNull();
	});
});
