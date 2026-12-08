import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SheetRenderer } from "./SheetRenderer";
import { scopeKeysFor } from "./scope-keys";
import { type ScopeValues, SheetValuesProvider } from "./sheet-values";
import { validateColumnWidth } from "./style-allowlist";
import type { SheetElement, SheetSchema } from "./types";

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

function renderSheet(elements: unknown[], values?: ScopeValues) {
	const schema = { schema_version: 1, elements } as SheetSchema;
	return render(
		<SheetValuesProvider mode="display" initialValues={values}>
			<SheetRenderer schema={schema} />
		</SheetValuesProvider>,
	);
}

const column = (extra: Record<string, unknown> = {}) => ({
	type: "column",
	content: [],
	...extra,
});

describe("row", () => {
	it("builds the grid template from its columns' widths, defaulting to a shrinkable 1fr", () => {
		const { container } = renderSheet([
			{ type: "row", content: [column({ width: "12rem" }), column()] },
		]);
		const row = container.querySelector<HTMLElement>(".char-sheet-row");
		expect(row?.classList.contains("char-sheet-row--columns")).toBe(true);
		expect(row?.style.getPropertyValue("--char-sheet-row-cols")).toBe(
			"12rem minmax(0, 1fr)",
		);
		expect(container.querySelectorAll(".char-sheet-column")).toHaveLength(2);
	});

	it("keeps an author's styles alongside the template variable", () => {
		const { container } = renderSheet([
			{ type: "row", styles: { "background-color": "#fff" }, content: [column()] },
		]);
		const row = container.querySelector<HTMLElement>(".char-sheet-row");
		expect(row?.style.backgroundColor).not.toBe("");
		expect(row?.style.getPropertyValue("--char-sheet-row-cols")).toBe("minmax(0, 1fr)");
	});

	it("is a plain stack, with no template, when it has no columns", () => {
		const { container } = renderSheet([
			{ type: "row", content: [{ type: "text", text: "hi" }] },
		]);
		const row = container.querySelector<HTMLElement>(".char-sheet-row");
		expect(row?.classList.contains("char-sheet-row--columns")).toBe(false);
		expect(row?.style.getPropertyValue("--char-sheet-row-cols")).toBe("");
	});

	it("falls back to the default track for an invalid width, with a warning", () => {
		const { container } = renderSheet([
			{ type: "row", content: [column({ width: "calc(1rem + 2px)" })] },
		]);
		const row = container.querySelector<HTMLElement>(".char-sheet-row");
		expect(row?.style.getPropertyValue("--char-sheet-row-cols")).toBe("minmax(0, 1fr)");
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("column width"));
	});

	it("stacks a row that mixes columns with other elements, and warns", () => {
		const { container } = renderSheet([
			{
				type: "row",
				content: [column(), { type: "text", text: "stray" }],
			},
		]);
		const row = container.querySelector<HTMLElement>(".char-sheet-row");
		expect(row?.classList.contains("char-sheet-row--columns")).toBe(false);
		expect(container.textContent).toContain("stray");
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("mixes"));
	});
});

describe("column", () => {
	it("warns when it is not a direct child of a row", () => {
		renderSheet([{ type: "section", content: [column()] }]);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("outside a row"));
	});

	it("renders its content, including a nested row", () => {
		const { container } = renderSheet([
			{
				type: "row",
				content: [
					column({
						content: [{ type: "row", content: [column(), column()] }],
					}),
				],
			},
		]);
		expect(container.querySelectorAll(".char-sheet-row")).toHaveLength(2);
		expect(container.querySelectorAll(".char-sheet-column")).toHaveLength(3);
		expect(warn).not.toHaveBeenCalled();
	});
});

describe("value scope", () => {
	it("is transparent: fields in columns share the root scope", () => {
		const keys = scopeKeysFor([
			{
				type: "row",
				content: [
					column({ content: [{ type: "input", name: "a", id: "i1" }] }),
					column({
						content: [
							{
								type: "row",
								content: [{ type: "input", name: "b", id: "i2" }],
							},
						],
					}),
				],
			},
		] as SheetElement[]);
		expect([...keys.keys()]).toEqual(["a", "b"]);
	});
});

describe("validateColumnWidth", () => {
	it.each(["2fr", "minmax(0, 2fr)"])("accepts %s", (width) => {
		expect(validateColumnWidth(width, "test")).toBe(width);
	});

	it.each(["repeat(2, 1fr)", 3 as unknown as string])("rejects %s", (width) => {
		expect(validateColumnWidth(width, "test")).toBeUndefined();
	});

	it("treats an absent width as the default without warning", () => {
		expect(validateColumnWidth(undefined, "test")).toBeUndefined();
		expect(warn).not.toHaveBeenCalled();
	});
});
