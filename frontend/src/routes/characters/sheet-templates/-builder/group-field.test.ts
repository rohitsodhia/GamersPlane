import { describe, expect, it } from "vitest";
import type { SheetElement } from "../-components/types";
import { boundControlIndex, slugName, withClassToken } from "./group-field";

const group = (...content: object[]) => ({ type: "group", content }) as SheetElement;

describe("slugName", () => {
	it.each([
		["Strength", "strength"],
		["Hit Points (max)", "hit_points_max"],
		["  --Perception-- ", "perception"],
		["Força", "forca"],
	])("%j becomes %j", (label, slug) => {
		expect(slugName(label)).toBe(slug);
	});

	it.each([
		["nothing usable", "!!!"],
		["no ASCII letters", "力量"],
		["a leading digit", "3 Hit Dice"],
		["empty", ""],
		["a reserved word", "True"],
	])("is empty for %s, so the caller keeps its name", (_case, label) => {
		expect(slugName(label)).toBe("");
	});
});

describe("withClassToken", () => {
	it("adds a token after the others", () => {
		expect(withClassToken("big wide", "stacked", true)).toBe("big wide stacked");
		expect(withClassToken(undefined, "stacked", true)).toBe("stacked");
	});

	it("removes only that token, in order, and drops the key when none are left", () => {
		expect(withClassToken("big stacked wide", "stacked", false)).toBe("big wide");
		expect(withClassToken("stacked", "stacked", false)).toBeUndefined();
	});

	it("leaves a class that already matches as written", () => {
		expect(withClassToken("big  stacked", "stacked", true)).toBe("big  stacked");
		expect(withClassToken(undefined, "stacked", false)).toBeUndefined();
	});
});

describe("boundControlIndex", () => {
	it("finds the only control, ignoring labels and non-labelable blocks", () => {
		expect(
			boundControlIndex(
				group(
					{ type: "label", text: "L" },
					{ type: "text", text: "t" },
					{
						type: "textarea",
						name: "n",
					},
				),
			),
		).toBe(2);
	});

	it("uses the control flagged attach_label when there are several", () => {
		expect(
			boundControlIndex(
				group(
					{ type: "input", name: "a" },
					{ type: "input", name: "b", attach_label: true },
				),
			),
		).toBe(1);
	});

	it.each([
		["none", group({ type: "label", text: "L" })],
		[
			"several and none flagged",
			group({ type: "input", name: "a" }, { type: "input", name: "b" }),
		],
		[
			"several flagged",
			group(
				{ type: "input", name: "a", attach_label: true },
				{ type: "input", name: "b", attach_label: true },
			),
		],
	])("is -1 with %s", (_case, node) => {
		expect(boundControlIndex(node)).toBe(-1);
	});
});
