import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import styles from "./char-sheet.module.css";
import { SheetRenderer } from "./SheetRenderer";
import { type ScopeValues, SheetValuesProvider } from "./sheet-values";
import { validateColumnGrow, validateColumnWidth } from "./style-allowlist";
import type { SheetSchema } from "./types";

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

const sheetRoot = (container: HTMLElement) =>
	container.querySelector(`.${styles["root"]}`);

const column = (extra: Record<string, unknown> = {}) => ({
	type: "column",
	content: [],
	...extra,
});

describe("row", () => {
	it("flows its children horizontally by default", () => {
		const { container } = renderSheet([{ type: "row", content: [column()] }]);
		const row = sheetRoot(container)?.firstElementChild;
		expect(row?.classList.contains(styles["orient-horizontal"])).toBe(true);
	});

	it("renders non-column children directly, mixed with columns", () => {
		const { container } = renderSheet([
			{
				type: "row",
				content: [
					{ type: "text", text: "loose" },
					column({ content: [{ type: "text", text: "in column" }] }),
					{ type: "group", content: [{ type: "text", text: "grouped" }] },
					{ type: "row", content: [column(), column()] },
				],
			},
		]);
		const row = sheetRoot(container)?.firstElementChild;
		expect(row?.querySelector(`:scope > .${styles["column"]}`)).not.toBeNull();
		expect(row?.querySelector(`:scope > .${styles["group"]}`)).not.toBeNull();
		expect(
			row?.querySelector(`:scope > .${styles["orient-horizontal"]}`),
		).not.toBeNull();
		expect(row?.textContent).toContain("loose");
		expect(warn).not.toHaveBeenCalled();
	});
});

describe("column", () => {
	it("sets no inline width or grow by default, leaving the stylesheet defaults", () => {
		const { container } = renderSheet([{ type: "row", content: [column()] }]);
		const col = container.querySelector<HTMLElement>(`.${styles["column"]}`);
		expect(col?.style.getPropertyValue("--char-sheet-column-width")).toBe("");
		expect(col?.style.getPropertyValue("--char-sheet-column-grow")).toBe("");
		expect(col?.classList.contains(styles["orient-vertical"])).toBe(true);
	});

	it("exposes width and grow as inline custom properties", () => {
		const { container } = renderSheet([
			{ type: "row", content: [column({ width: "12rem", grow: 2 })] },
		]);
		const col = container.querySelector<HTMLElement>(`.${styles["column"]}`);
		expect(col?.style.getPropertyValue("--char-sheet-column-width")).toBe("12rem");
		expect(col?.style.getPropertyValue("--char-sheet-column-grow")).toBe("2");
	});

	it("keeps grow 0 rather than treating it as absent", () => {
		const { container } = renderSheet([
			{ type: "row", content: [column({ grow: 0 })] },
		]);
		const col = container.querySelector<HTMLElement>(`.${styles["column"]}`);
		expect(col?.style.getPropertyValue("--char-sheet-column-grow")).toBe("0");
	});

	it("drops an invalid width or grow with a warning", () => {
		const { container } = renderSheet([
			{ type: "row", content: [column({ width: "1fr", grow: -1 })] },
		]);
		const col = container.querySelector<HTMLElement>(`.${styles["column"]}`);
		expect(col?.style.getPropertyValue("--char-sheet-column-width")).toBe("");
		expect(col?.style.getPropertyValue("--char-sheet-column-grow")).toBe("");
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("column width"));
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("column grow"));
	});
});

describe("orient_children", () => {
	it("overrides the default on row, column, and section", () => {
		const { container } = renderSheet([
			{ type: "row", orient_children: "vertical", content: [] },
			{ type: "column", orient_children: "horizontal", content: [] },
			{ type: "section", orient_children: "horizontal", content: [] },
		]);
		expect(
			sheetRoot(container)?.children[0].classList.contains(styles["orient-vertical"]),
		).toBe(true);
		expect(
			sheetRoot(container)?.children[1].classList.contains(styles["orient-horizontal"]),
		).toBe(true);
		expect(
			sheetRoot(container)?.children[2].classList.contains(styles["orient-horizontal"]),
		).toBe(true);
	});

	it("defaults a section to vertical", () => {
		const { container } = renderSheet([{ type: "section", content: [] }]);
		expect(
			sheetRoot(container)?.firstElementChild?.classList.contains(
				styles["orient-vertical"],
			),
		).toBe(true);
	});

	it("falls back to the default for an unknown value, with a warning", () => {
		const { container } = renderSheet([
			{ type: "row", orient_children: "diagonal", content: [] },
		]);
		expect(
			sheetRoot(container)?.firstElementChild?.classList.contains(
				styles["orient-horizontal"],
			),
		).toBe(true);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("orient_children"));
	});
});

describe("base keys on layout containers", () => {
	it.each([
		"row",
		"column",
		"section",
	])("applies class and class_when on a %s", (type) => {
		const { container } = renderSheet([
			{
				type,
				class: "boxed",
				class_when: { stacked: 1 },
				content: [],
			},
		]);
		const el = sheetRoot(container)?.firstElementChild;
		expect(el?.classList.contains("char-sheet--boxed")).toBe(true);
		expect(el?.classList.contains("char-sheet--stacked")).toBe(true);
	});
});

describe("validateColumnWidth", () => {
	it.each(["12rem", "200px", "1.5em", "0"])("accepts %s", (width) => {
		expect(validateColumnWidth(width, "test")).toBe(width);
	});

	it.each([
		"1fr",
		"minmax(0, 1fr)",
		"50%",
		"auto",
		"-2rem",
		"calc(1rem + 2px)",
		3,
	])("rejects %s", (width) => {
		expect(validateColumnWidth(width, "test")).toBeUndefined();
	});

	it("treats an absent width as the default without warning", () => {
		expect(validateColumnWidth(undefined, "test")).toBeUndefined();
		expect(warn).not.toHaveBeenCalled();
	});
});

describe("validateColumnGrow", () => {
	it.each([0, 1, 2.5])("accepts %s", (grow) => {
		expect(validateColumnGrow(grow, "test")).toBe(grow);
	});

	it.each([-1, "2", Number.NaN])("rejects %s", (grow) => {
		expect(validateColumnGrow(grow, "test")).toBeUndefined();
	});
});
