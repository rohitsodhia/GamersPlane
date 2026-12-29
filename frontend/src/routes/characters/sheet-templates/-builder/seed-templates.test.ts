import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { NodePath } from "../-components/node-path";
import type { SheetElement, SheetSchema } from "../-components/types";
import { ELEMENT_TYPES } from "./descriptors";
import { canInsert } from "./placement";
import { duplicate, move, remove, setKey } from "./tree-ops";
import { serializeLayout } from "./use-builder-history";

const TEMPLATES_DIR = resolve(process.cwd(), "..", "cli", "data", "sheet_templates");

const seedFiles = readdirSync(TEMPLATES_DIR).filter((name) => name.endsWith(".json"));

const readSeed = (file: string) =>
	JSON.parse(readFileSync(resolve(TEMPLATES_DIR, file), "utf8")) as SheetSchema;

interface Placement {
	path: NodePath;
	parentPath: NodePath | null;
	slot: string;
	node: SheetElement;
}

/** Every element in the layout with where it sits, parents before children. */
function placementsOf(schema: SheetSchema): Placement[] {
	const out: Placement[] = [];
	const walk = (nodes: SheetElement[], parentPath: NodePath | null, slot: string) => {
		nodes.forEach((node, index) => {
			const path = [...(parentPath ?? []), slot, index];
			out.push({ path, parentPath, slot, node });
			for (const key of ["content", "header", "template"]) {
				const children = (node as unknown as Record<string, unknown>)[key];
				if (Array.isArray(children)) walk(children as SheetElement[], path, key);
			}
		});
	};
	walk(schema.elements, null, "elements");
	return out;
}

it("finds the seed templates", () => {
	expect(seedFiles.length).toBeGreaterThan(0);
});

describe.each(seedFiles)("seed template %s", (file) => {
	const schema = readSeed(file);
	const placements = placementsOf(schema);

	it("only uses element types the builder describes", () => {
		for (const { node } of placements) expect(ELEMENT_TYPES).toContain(node.type);
	});

	it("puts every node in a slot that accepts it", () => {
		const rejected = placements
			.filter(
				({ parentPath, slot, node }) => !canInsert(schema, parentPath, slot, node),
			)
			.map(({ path }) => path.join("."));
		expect(rejected).toEqual([]);
	});

	it("is unchanged by operations that cancel out, with identical key order", () => {
		const original = serializeLayout(schema);
		expect(schema.elements.length).toBeGreaterThan(1);
		const first: NodePath = ["elements", 0];
		const last: NodePath = ["elements", schema.elements.length - 1];

		const moved = move(move(schema, first, 1).schema, ["elements", 1], -1).schema;
		expect(serializeLayout(moved)).toBe(original);

		const copied = duplicate(schema, last);
		expect(
			serializeLayout(remove(copied.schema, copied.selection as NodePath).schema),
		).toBe(original);

		const set = setKey(schema, first, "class", "x");
		expect(serializeLayout(set.schema)).not.toBe(original);
		expect(serializeLayout(setKey(set.schema, first, "class", undefined).schema)).toBe(
			original,
		);
	});
});
