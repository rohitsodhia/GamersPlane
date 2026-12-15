import { describe, expect, it } from "vitest";
import type { SheetSchema } from "../-components/types";
import { describeTarget, insertTarget, insertWording } from "./targets";

const layoutOf = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

const ROW = layoutOf({
	type: "section",
	orient_children: "horizontal",
	content: [{ type: "input", name: "dex" }],
});
const COLUMN = layoutOf({
	type: "section",
	content: [{ type: "input", name: "dex" }],
});
const CHILD = ["elements", 0, "content", 0];

describe("insertWording", () => {
	it.each([
		["vertical", "before", "↑+", "Add before"],
		["vertical", "after", "↓+", "Add after"],
		["horizontal", "before", "←+", "Add to the left"],
		["horizontal", "after", "→+", "Add to the right"],
		["horizontal", "inside", "↳+", "Add inside"],
	] as const)("%s %s reads %s %s", (axis, mode, glyph, label) => {
		expect(insertWording(axis, mode)).toMatchObject({ glyph, label });
	});
});

describe("describeTarget", () => {
	it("says left of or right of in a horizontal parent", () => {
		expect(describeTarget(insertTarget(ROW, CHILD, "before"))).toBe(
			'Adds left of Text field "dex".',
		);
		expect(describeTarget(insertTarget(ROW, CHILD, "after"))).toBe(
			'Adds right of Text field "dex".',
		);
	});

	it("says before or after in a vertical parent", () => {
		expect(describeTarget(insertTarget(COLUMN, CHILD, "after"))).toBe(
			'Adds after Text field "dex".',
		);
	});
});
