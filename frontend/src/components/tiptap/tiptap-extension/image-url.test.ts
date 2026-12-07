import { describe, expect, it } from "vitest";
import { parseImageUrl } from "./image-extension";

describe("parseImageUrl", () => {
	it("accepts a plain address with surrounding whitespace", () => {
		expect(parseImageUrl("  https://i.imgur.com/FiNpwMZ.png \n")).toBe(
			"https://i.imgur.com/FiNpwMZ.png",
		);
	});

	it("unwraps the BBCode copy output", () => {
		expect(parseImageUrl("[img]https://i.imgur.com/FiNpwMZ.png[/img]")).toBe(
			"https://i.imgur.com/FiNpwMZ.png",
		);
	});

	it("unwraps BBCode regardless of case and inner whitespace", () => {
		expect(parseImageUrl(" [IMG] https://i.imgur.com/a.png [/Img] ")).toBe(
			"https://i.imgur.com/a.png",
		);
	});

	it.each(["[img]javascript:alert(1)[/img]", "[img][/img]"])("rejects %j", (value) => {
		expect(parseImageUrl(value)).toBeNull();
	});

	it("rejects non-strings", () => {
		expect(parseImageUrl(undefined)).toBeNull();
	});
});
