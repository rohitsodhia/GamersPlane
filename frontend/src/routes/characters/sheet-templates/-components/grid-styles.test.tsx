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

	it("layers a row's own bundle over the grid's row_class, per property", () => {
		const schema = {
			schema_version: 1,
			classes: {
				every: { "background-color": "red", "font-style": "italic" },
				own: { "background-color": "blue" },
			},
			elements: [
				{
					type: "grid",
					name: "g",
					row_class: "every boxed",
					content: [
						{
							type: "grid_row",
							key: "a",
							class: "own",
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

		const row = screen.getByText("Cell").parentElement;
		expect(row).toHaveClass("char-sheet--boxed");
		expect(row).toHaveStyle({
			backgroundColor: "rgb(0, 0, 255)",
			fontStyle: "italic",
		});
	});
});

describe("an author's text-align in a table", () => {
	// Cells read this variable in place of their default, inherited or their own.
	const authorAlign = (element: Element | null | undefined) =>
		(element as HTMLElement).style.getPropertyValue("--char-sheet-author-align");

	it("is published from a header, a row, a row_class bundle, and a cell", () => {
		const schema = {
			schema_version: 1,
			classes: { end: { "text-align": "right" } },
			elements: [
				{
					type: "grid",
					name: "g",
					content: [
						{
							type: "grid_header",
							styles: { "text-align": "left" },
							content: [{ type: "text", text: "Head" }],
						},
						{
							type: "grid_row",
							key: "a",
							styles: { "text-align": "center" },
							content: [
								{ type: "text", text: "Row" },
								{ type: "input", name: "x", styles: { "text-align": "right" } },
							],
						},
					],
				},
				{
					type: "repeater",
					name: "r",
					row_layout: "row",
					columns: ["1fr"],
					row_class: "end",
					min: 1,
					content: [{ type: "text", text: "Bundled" }],
				},
			],
		} as SheetSchema;
		const { container } = render(
			<SheetValuesProvider mode="edit">
				<SheetRenderer schema={schema} />
			</SheetValuesProvider>,
		);

		expect(authorAlign(screen.getByText("Head").parentElement?.parentElement)).toBe(
			"start",
		);
		expect(authorAlign(screen.getByText("Row").parentElement)).toBe("center");
		expect(authorAlign(screen.getByText("Bundled").parentElement)).toBe("end");
		expect(authorAlign(container.querySelector('[name="x"]'))).toBe("end");
	});
});

describe("repeater row and add button styling", () => {
	it("applies bundles and utility classes from row_class and add_class", () => {
		const schema = {
			schema_version: 1,
			classes: { shade: { "background-color": "red" }, loud: { color: "blue" } },
			elements: [
				{
					type: "repeater",
					name: "r",
					row_class: "shade boxed",
					add_class: "loud centered",
					content: [{ type: "text", text: "Cell" }],
				},
			],
		} as SheetSchema;
		render(
			<SheetValuesProvider mode="edit">
				<SheetRenderer schema={schema} />
			</SheetValuesProvider>,
		);

		const row = screen.getByText("Cell").parentElement;
		expect(row).toHaveClass("char-sheet--boxed");
		expect(row).toHaveStyle({ backgroundColor: "rgb(255, 0, 0)" });
		const add = screen.getByRole("button", { name: "Add" });
		expect(add).toHaveClass("char-sheet--centered");
		expect(add).toHaveStyle({ color: "rgb(0, 0, 255)" });
	});
});
