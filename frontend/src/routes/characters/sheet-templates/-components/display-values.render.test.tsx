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

function isStyled(values?: ScopeValues) {
	const { container } = render(
		<SheetValuesProvider mode="display" initialValues={values}>
			<SheetRenderer schema={schema} />
		</SheetValuesProvider>,
	);
	return container.querySelector('[style*="color"]') != null;
}

describe("display mode defaults", () => {
	it("lets a style_when read an input's default instead of a blank value", () => {
		expect(isStyled({ hp: "0" })).toBe(true);
		expect(isStyled()).toBe(false);
	});
});
