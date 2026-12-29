import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import styles from "./char-sheet.module.css";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";
import type { SheetSchema } from "./types";

describe("column tracks", () => {
	it("put `columns` on the grid and repeater, and `col` on the header cell", () => {
		const schema = {
			schema_version: 1,
			elements: [
				{
					type: "grid",
					name: "g",
					columns: ["2fr", "1fr"],
					content: [
						{
							type: "grid_header",
							content: [{ type: "text", text: "GridHead", col: 2 }],
						},
					],
				},
				{
					type: "repeater",
					name: "r",
					columns: ["3rem", "auto"],
					header: [{ type: "text", text: "RowsHead", col: 2 }],
					content: [{ type: "input", name: "qty" }],
				},
			],
		} as SheetSchema;
		const { container } = render(
			<SheetValuesProvider mode="edit">
				<SheetRenderer schema={schema} />
			</SheetValuesProvider>,
		);

		const element = (name: string) =>
			container.querySelector<HTMLElement>(`.${styles[name]}`);
		expect(element("grid")?.style.gridTemplateColumns).toBe("2fr 1fr");
		expect(element("repeater")?.style.gridTemplateColumns).toBe("3rem auto");
		for (const text of ["GridHead", "RowsHead"]) {
			expect(screen.getByText(text).parentElement?.style.gridColumn).toBe("2");
		}
	});
});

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
