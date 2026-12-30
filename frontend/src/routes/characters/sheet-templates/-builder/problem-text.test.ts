import { describe, expect, it } from "vitest";
import { countText, problemLevels, summaryText } from "./problem-text";
import type { Problem, ProblemLevel } from "./problems";

const problem = (level: ProblemLevel, index = 0): Problem => ({
	path: ["elements", index],
	level,
	message: `${level} ${index}`,
});
const ERROR = problem("error");
const WARNING = problem("warning");

describe("summaryText", () => {
	it.each([
		["one error", [ERROR], "1 problem to fix before publishing"],
		[
			"errors and a warning",
			[ERROR, ERROR, WARNING],
			"2 problems to fix before publishing, and 1 warning",
		],
		["only warnings", [WARNING, WARNING], "2 warnings"],
	])("words %s", (_case, problems, text) => {
		expect(summaryText(problems)).toBe(text);
	});
});

describe("countText", () => {
	it("counts each level a block has, errors first", () => {
		expect(countText([WARNING, ERROR, WARNING])).toBe("1 error, 2 warnings");
	});
});

describe("problemLevels", () => {
	it("keeps the worst level of each block, in either order, and skips whole-template problems", () => {
		const levels = problemLevels([
			{ path: null, level: "error", message: "whole" },
			problem("warning", 0),
			problem("error", 0),
			problem("error", 1),
			problem("warning", 1),
			problem("warning", 2),
		]);

		expect([...levels]).toEqual([
			["elements.0", "error"],
			["elements.1", "error"],
			["elements.2", "warning"],
		]);
	});
});
