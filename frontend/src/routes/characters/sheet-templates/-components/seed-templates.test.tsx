import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	type MockInstance,
	vi,
} from "vitest";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";
import type { SheetSchema } from "./types";

let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
	warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

// `test_sheet_layout.json` is excluded: it deliberately includes invalid values
// to exercise the renderer's fallbacks, so it always warns.
describe("seed templates", () => {
	it("renders the dnd5 sheet without renderer warnings", () => {
		const schema = JSON.parse(
			readFileSync(
				resolve(process.cwd(), "..", "cli", "data", "sheet_templates", "dnd5.json"),
				"utf8",
			),
		) as SheetSchema;
		render(
			<SheetValuesProvider mode="display">
				<SheetRenderer schema={schema} />
			</SheetValuesProvider>,
		);
		const sheetWarnings = warn.mock.calls.filter(([message]) =>
			String(message).startsWith("[sheet]"),
		);
		expect(sheetWarnings).toEqual([]);
	});
});
