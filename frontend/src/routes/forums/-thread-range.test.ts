import { describe, expect, it } from "vitest";
import { extendRange, rangePages, threadPostIndex } from "./-thread-range";

describe("extendRange", () => {
	it("adds the page before the range", () => {
		expect(extendRange({ first: 3, last: 4 }, "previous", 10)).toEqual({
			first: 2,
			last: 4,
		});
	});

	it("adds the page after the range", () => {
		expect(extendRange({ first: 3, last: 4 }, "more", 10)).toEqual({
			first: 3,
			last: 5,
		});
	});

	it("stops at the thread's first page", () => {
		const range = { first: 1, last: 2 };
		expect(extendRange(range, "previous", 10)).toBe(range);
	});

	it("stops at the thread's last page", () => {
		const range = { first: 9, last: 10 };
		expect(extendRange(range, "more", 10)).toBe(range);
	});
});

describe("rangePages", () => {
	it("lists every page in the range", () => {
		expect(rangePages({ first: 2, last: 4 })).toEqual([2, 3, 4]);
		expect(rangePages({ first: 5, last: 5 })).toEqual([5]);
	});
});

describe("threadPostIndex", () => {
	it("continues the count across pages", () => {
		expect(threadPostIndex(1, 0, 20)).toBe(0);
		expect(threadPostIndex(3, 4, 20)).toBe(44);
	});
});
