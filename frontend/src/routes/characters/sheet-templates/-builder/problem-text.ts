import { pathKey } from "../-components/node-path";
import type { Problem, ProblemLevel } from "./problems";

export const LEVEL_LABELS: Record<ProblemLevel, string> = {
	error: "Error",
	warning: "Warning",
};

const counted = (count: number, noun: string) =>
	`${count} ${noun}${count === 1 ? "" : "s"}`;

const countOf = (problems: readonly Problem[], level: ProblemLevel) =>
	problems.filter((problem) => problem.level === level).length;

export const worstLevel = (problems: readonly Problem[]): ProblemLevel =>
	countOf(problems, "error") > 0 ? "error" : "warning";

/** `1 error`, `2 warnings`, or `1 error, 2 warnings`. */
export function countText(problems: readonly Problem[]): string {
	return (["error", "warning"] as const)
		.flatMap((level) => {
			const count = countOf(problems, level);
			return count > 0 ? [counted(count, level)] : [];
		})
		.join(", ");
}

export const insideText = (problems: readonly Problem[]) =>
	`${counted(problems.length, "problem")} inside`;

export function summaryText(problems: readonly Problem[]): string {
	const errors = countOf(problems, "error");
	const warnings = countOf(problems, "warning");
	if (errors === 0) return counted(warnings, "warning");
	const fix = `${counted(errors, "problem")} to fix before publishing`;
	return warnings > 0 ? `${fix}, and ${counted(warnings, "warning")}` : fix;
}

/** The worst level of each block that has a problem, by `pathKey`. */
export function problemLevels(
	problems: readonly Problem[],
): ReadonlyMap<string, ProblemLevel> {
	const levels = new Map<string, ProblemLevel>();
	for (const { path, level } of problems) {
		if (!path) continue;
		const key = pathKey(path);
		if (levels.get(key) !== "error") levels.set(key, level);
	}
	return levels;
}
