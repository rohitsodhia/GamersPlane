import { describe, expect, it } from "vitest";
import { targetOutcome } from "./basic-outcome";

describe("targetOutcome", () => {
	it("succeeds at the target and fails just below it", () => {
		expect(targetOutcome(15, 15)).toEqual({ label: "Success", color: "green" });
		expect(targetOutcome(14, 15)).toEqual({ label: "Failed", color: "red" });
	});
});
