import { describe, expect, it } from "vitest";
import { jsonErrorLocation } from "./-json-error-location";

const TEXT = '{\n  "a": 1,\n  b\n}';

describe("jsonErrorLocation", () => {
	it("turns V8's offset into a line and column", () => {
		expect(
			jsonErrorLocation("Expected property name in JSON at position 14", TEXT),
		).toEqual({ offset: 14, line: 3, column: 3 });
	});

	it("turns Firefox's line and column into an offset", () => {
		expect(
			jsonErrorLocation(
				"JSON.parse: expected property name at line 3 column 3 of the JSON data",
				TEXT,
			),
		).toEqual({ offset: 14, line: 3, column: 3 });
	});

	it("gives nothing for a message without a location", () => {
		expect(jsonErrorLocation("JSON Parse error: Expected '}'", TEXT)).toBeNull();
	});

	it("stops an offset past the end at the end of the text", () => {
		expect(jsonErrorLocation("Unexpected end at position 999", TEXT)).toEqual({
			offset: TEXT.length,
			line: 4,
			column: 2,
		});
	});
});
