import { describe, expect, it } from "vitest";
import type { SheetSchema } from "../-components/types";
import {
	ancestorsOf,
	getAt,
	getNode,
	isValidPath,
	outerLists,
	parentOf,
} from "./paths";

const layout = {
	schema_version: 1,
	elements: [
		{ type: "section", content: [{ type: "label", text: "a" }] },
		{
			type: "repeater",
			name: "r",
			header: [{ type: "text", text: "h" }],
			content: [{ type: "input", name: "i" }],
		},
	],
} as SheetSchema;

describe("getNode", () => {
	it("walks nested slots to an element", () => {
		expect(getNode(layout, ["elements", 1, "header", 0])).toEqual({
			type: "text",
			text: "h",
		});
	});

	it("returns undefined for a missing index, a missing slot, or a non-element value", () => {
		expect(getNode(layout, ["elements", 5])).toBeUndefined();
		expect(getNode(layout, ["elements", 0, "header", 0])).toBeUndefined();
		expect(getNode(layout, ["elements", 0, "content"])).toBeUndefined();
	});

	it("does not follow inherited keys or a numeric segment into an object", () => {
		expect(getAt(layout, ["elements", 0, "constructor"])).toBeUndefined();
		expect(getAt(layout, ["elements", 0, 0])).toBeUndefined();
	});
});

describe("parentOf", () => {
	it("reports a root-level node's parent as null", () => {
		expect(parentOf(["elements", 3])).toEqual({
			parentPath: null,
			slot: "elements",
			index: 3,
		});
	});

	it("splits a nested path into parent, slot, and index", () => {
		expect(parentOf(["elements", 1, "header", 0])).toEqual({
			parentPath: ["elements", 1],
			slot: "header",
			index: 0,
		});
	});

	it("returns null for a path that doesn't end in slot + index", () => {
		expect(parentOf([])).toBeNull();
		expect(parentOf(["elements"])).toBeNull();
		expect(parentOf(["elements", 0, "content"])).toBeNull();
	});
});

describe("ancestorsOf and outerLists", () => {
	it("lists element ancestors outermost first, excluding the node itself", () => {
		expect(ancestorsOf(["elements", 1, "content", 2, "row", 0])).toEqual([
			["elements", 1],
			["elements", 1, "content", 2],
		]);
		expect(ancestorsOf(["elements", 0])).toEqual([]);
	});

	it("lists enclosing lists innermost first up to the root", () => {
		expect(outerLists(["elements", 1, "content", 2, "row"])).toEqual([
			["elements", 1, "content", 2, "row"],
			["elements", 1, "content"],
			["elements"],
		]);
	});
});

describe("isValidPath", () => {
	it("accepts a path to an existing element", () => {
		expect(isValidPath(layout, ["elements", 1, "content", 0])).toBe(true);
	});

	it.each([
		["too short", ["elements"]],
		["a slot without an index", ["elements", 0, "content"]],
		["a wrong root key", ["content", 0]],
		["a missing element", ["elements", 9]],
		["swapped segment kinds", ["elements", 0, 1, "content"]],
	])("rejects %s", (_name, path) => {
		expect(isValidPath(layout, path as (string | number)[])).toBe(false);
	});
});
