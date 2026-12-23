import { describe, expect, it } from "vitest";
import { pbtaOutcome } from "./pbta-roll";

describe("pbtaOutcome", () => {
	it.each([
		[6, "Miss", "red"],
		[7, "Weak hit", "blue"],
		[9, "Weak hit", "blue"],
		[10, "Strong hit", "green"],
	])("names a total of %i a %s", (total, label, color) => {
		expect(pbtaOutcome(total, false)).toEqual({ label, color });
		expect(pbtaOutcome(total, true)).toEqual({ label, color });
	});

	it("gives 12+ its own result only for an advanced move", () => {
		expect(pbtaOutcome(12, false).label).toBe("Strong hit");
		expect(pbtaOutcome(12, true)).toEqual({ label: "Critical hit", color: "green" });
		expect(pbtaOutcome(11, true).label).toBe("Strong hit");
	});
});
