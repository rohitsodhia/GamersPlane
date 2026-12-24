/** A `vs` target is always "meet or beat"; the API stores only the number. */
export function targetOutcome(
	total: number,
	target: number,
): { label: string; color: "green" | "red" } {
	return total >= target
		? { label: "Success", color: "green" }
		: { label: "Failed", color: "red" };
}
