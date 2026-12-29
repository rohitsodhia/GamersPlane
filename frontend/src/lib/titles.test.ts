import { describe, expect, it } from "vitest";
import { titleError, toReplyTitle } from "./titles";

describe("titleError", () => {
	it("treats a blank title as missing", () => {
		expect(titleError("   ", 100)).toBe("Title is required.");
	});

	it("measures the trimmed title in code points", () => {
		expect(titleError(`  ${"🎲".repeat(10)}  `, 10)).toBeUndefined();
		expect(titleError("a".repeat(11), 10)).toBe(
			"Title must be 10 characters or fewer.",
		);
	});
});

describe("toReplyTitle", () => {
	it("prefixes a title once", () => {
		expect(toReplyTitle("Hello")).toBe("Re: Hello");
		expect(toReplyTitle("Re: Hello")).toBe("Re: Hello");
	});

	it("trims a long reply title to the limit without splitting a character", () => {
		expect(toReplyTitle("🎲".repeat(100))).toBe(`Re: ${"🎲".repeat(96)}`);
	});

	it("leaves no trailing space where it cuts", () => {
		expect(toReplyTitle(`${"a".repeat(95)} bcd`)).toBe(`Re: ${"a".repeat(95)}`);
	});
});
