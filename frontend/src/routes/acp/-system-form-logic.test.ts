import { describe, expect, it } from "vitest";
import {
	followSortName,
	moveItem,
	validateBasicRow,
	validateHttpUrl,
	validateLogoFile,
	validateRequiredName,
	validateSystemId,
} from "./-system-form-logic";

describe("followSortName", () => {
	it("follows the name while sort name equals the lowercased previous name", () => {
		expect(followSortName("Pathfinder", "pathfinder", "Pathfinder 2e")).toBe(
			"pathfinder 2e",
		);
	});

	it("fills an empty sort name", () => {
		expect(followSortName("", "", "Fate")).toBe("fate");
	});

	it("stops following once the user has made it differ", () => {
		expect(followSortName("The Dark Eye", "dark eye", "The Dark Eye 5")).toBe(
			"dark eye",
		);
	});
});

describe("moveItem", () => {
	it("swaps with the neighbour in the given direction", () => {
		expect(moveItem(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
		expect(moveItem(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"]);
	});

	it("leaves the list alone at either end", () => {
		const items = ["a", "b"];
		expect(moveItem(items, 0, -1)).toBe(items);
		expect(moveItem(items, 1, 1)).toBe(items);
	});
});

describe("validateRequiredName", () => {
	it("flags blank and over-length names using the label", () => {
		expect(validateRequiredName("   ", "Name")).toBe("Name is required.");
		expect(validateRequiredName("a".repeat(41), "Sort name")).toContain("Sort name");
		expect(validateRequiredName(" ok ", "Name")).toBeUndefined();
	});
});

describe("validateSystemId", () => {
	it("accepts valid ids and rejects empty, uppercase, symbols, and over-length ids", () => {
		expect(validateSystemId("dnd_5e")).toBeUndefined();
		expect(validateSystemId("")).toBe("ID is required.");
		expect(validateSystemId("DnD")).toBeDefined();
		expect(validateSystemId("a-b")).toBeDefined();
		expect(validateSystemId("a".repeat(21))).toBeDefined();
		expect(validateSystemId("a".repeat(20))).toBeUndefined();
	});
});

describe("validateHttpUrl", () => {
	it("accepts http and https", () => {
		expect(validateHttpUrl("https://example.com/a", 500)).toBeUndefined();
		expect(validateHttpUrl("http://example.com", 500)).toBeUndefined();
	});

	it("rejects other schemes, missing hosts, spaces, and over-length urls", () => {
		expect(validateHttpUrl("ftp://example.com", 500)).toBeDefined();
		expect(validateHttpUrl("example.com", 500)).toBeDefined();
		expect(validateHttpUrl("https://exa mple.com", 500)).toBeDefined();
		expect(validateHttpUrl(`https://e.com/${"a".repeat(500)}`, 500)).toBeDefined();
	});
});

describe("validateBasicRow", () => {
	it("returns no errors for a valid row", () => {
		expect(validateBasicRow({ label: "Core Book", url: "https://a.com" })).toEqual({});
	});

	it("flags a blank label and a blank url separately", () => {
		const errors = validateBasicRow({ label: "  ", url: "" });
		expect(errors.label).toBeDefined();
		expect(errors.url).toBeDefined();
	});

	it("flags an over-length label and a bad url", () => {
		const errors = validateBasicRow({ label: "a".repeat(101), url: "nope" });
		expect(errors.label).toBeDefined();
		expect(errors.url).toBeDefined();
	});
});

describe("validateLogoFile", () => {
	it("accepts an allowed type within the size limit", () => {
		expect(validateLogoFile({ type: "image/webp", size: 1000 })).toBeUndefined();
	});

	it("rejects other types and files over 2MB", () => {
		expect(validateLogoFile({ type: "image/gif", size: 1000 })).toBeDefined();
		expect(
			validateLogoFile({ type: "image/png", size: 2 * 1024 * 1024 + 1 }),
		).toBeDefined();
	});
});
