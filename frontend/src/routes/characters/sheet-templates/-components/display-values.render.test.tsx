import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SheetRenderer } from "./SheetRenderer";
import { type ScopeValues, SheetValuesProvider } from "./sheet-values";
import type { SheetSchema } from "./types";

const schema: SheetSchema = {
	schema_version: 1,
	elements: [
		{ type: "input", id: "hp", name: "hp", default: 10 },
		{
			type: "text",
			text: "Bloodied",
			style_when: [
				{
					when: { op: "<", args: [{ ref: "hp" }, 1] },
					styles: { color: "red" },
				},
			],
		},
	],
};

function isStyled(mode: "edit" | "display", values?: ScopeValues) {
	const { container } = render(
		<SheetValuesProvider mode={mode} initialValues={values}>
			<SheetRenderer schema={schema} />
		</SheetValuesProvider>,
	);
	return container.querySelector('[style*="color"]') != null;
}

describe("display mode defaults", () => {
	it("lets a style_when read an input's default instead of a blank value", () => {
		expect(isStyled("display", { hp: "0" })).toBe(true);
		expect(isStyled("display")).toBe(false);
	});

	it("is unchanged in edit mode", () => {
		expect(isStyled("edit")).toBe(false);
	});
});
