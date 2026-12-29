import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";
import type { SheetSchema } from "./types";

describe("grid row and header styling", () => {
	it("applies their own styles, classes, and bundles", () => {
		const schema = {
			schema_version: 1,
			classes: { shade: { "background-color": "red" } },
			elements: [
				{
					type: "grid",
					name: "g",
					content: [
						{
							type: "grid_header",
							class: "boxed",
							styles: { "font-style": "italic" },
							content: [{ type: "text", text: "Head" }],
						},
						{
							type: "grid_row",
							key: "a",
							class: "shade",
							styles: { "text-align": "right" },
							content: [{ type: "text", text: "Cell" }],
						},
					],
				},
			],
		} as SheetSchema;
		render(
			<SheetValuesProvider mode="edit">
				<SheetRenderer schema={schema} />
			</SheetValuesProvider>,
		);

		const header = screen.getByText("Head").parentElement?.parentElement;
		expect(header).toHaveClass("char-sheet--boxed");
		expect(header).toHaveStyle({ fontStyle: "italic" });
		expect(screen.getByText("Cell").parentElement).toHaveStyle({
			backgroundColor: "rgb(255, 0, 0)",
			textAlign: "right",
		});
	});
});
