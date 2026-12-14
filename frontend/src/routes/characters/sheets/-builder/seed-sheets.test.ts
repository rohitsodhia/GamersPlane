import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SheetElement, SheetSchema } from "../-components/types";
import { canInsert, ELEMENT_TYPES } from "./descriptors";
import { isValidPath, type NodePath } from "./paths";
import { duplicate, move, remove, setKey } from "./tree-ops";
import { serializeLayout } from "./use-builder-history";

const SHEETS_DIR = resolve(process.cwd(), "..", "cli", "data", "sheets");
const files = readdirSync(SHEETS_DIR).filter((name) => name.endsWith(".json"));

beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

interface Placement {
	path: NodePath;
	parentPath: NodePath | null;
	slot: string;
	node: SheetElement;
}

function walk(
	nodes: SheetElement[],
	parentPath: NodePath | null,
	slot: string,
	out: Placement[],
) {
	nodes.forEach((node, index) => {
		const path = [...(parentPath ?? []), slot, index];
		out.push({ path, parentPath, slot, node });
		for (const key of ["content", "header", "row"]) {
			const children = (node as unknown as Record<string, unknown>)[key];
			if (Array.isArray(children)) walk(children as SheetElement[], path, key, out);
		}
	});
}

it("finds the seed sheets", () => {
	expect(files.length).toBeGreaterThan(0);
});

describe.each(files)("seed sheet %s", (file) => {
	const schema = JSON.parse(
		readFileSync(resolve(SHEETS_DIR, file), "utf8"),
	) as SheetSchema;
	const placements: Placement[] = [];
	walk(schema.elements, null, "elements", placements);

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

	it("addresses every node by a valid path", () => {
		for (const { path } of placements) expect(isValidPath(schema, path)).toBe(true);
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
