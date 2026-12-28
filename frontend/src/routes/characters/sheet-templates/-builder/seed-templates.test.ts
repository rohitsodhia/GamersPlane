import { describe, expect, it } from "vitest";
import { canInsert, ELEMENT_TYPES } from "./descriptors";
import type { NodePath } from "./paths";
import { placementsOf, readSeed, seedFiles } from "./seed-templates.fixtures";
import { duplicate, move, remove, setKey } from "./tree-ops";
import { serializeLayout } from "./use-builder-history";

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
