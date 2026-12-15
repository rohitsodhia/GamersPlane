import { describe, expect, it } from "vitest";
import { paneSideFor } from "./pane-side";

const WIDTH = 1000;

describe("paneSideFor", () => {
	it("docks at the end for a block starting in the left half, however wide", () => {
		expect(paneSideFor({ left: 0 }, WIDTH)).toBe("end");
		expect(paneSideFor({ left: 499 }, WIDTH)).toBe("end");
	});

	it("docks at the start for a block starting at or past the middle", () => {
		expect(paneSideFor({ left: 500 }, WIDTH)).toBe("start");
		expect(paneSideFor({ left: 800 }, WIDTH)).toBe("start");
	});
});
