import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import styles from "./char-sheet.module.css";
import { SheetRenderer } from "./SheetRenderer";
import { type ScopeValues, SheetValuesProvider } from "./sheet-values";
import { validateSectionGrow, validateSectionWidth } from "./style-allowlist";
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

const section = (extra: Record<string, unknown> = {}) => ({
	type: "section",
	content: [],
	...extra,
});

const inRow = (child: Record<string, unknown>) => ({
	type: "section",
	orient_children: "horizontal",
	content: [child],
});

describe("section sizing", () => {
	it("sets no inline vars without width or grow", () => {
		const { container } = renderSheet([inRow(section())]);
		const child = sheetRoot(container)?.firstElementChild
			?.firstElementChild as HTMLElement;
		expect(child.style.getPropertyValue("--char-sheet-section-width")).toBe("");
		expect(child.style.getPropertyValue("--char-sheet-section-grow")).toBe("");
	});

	it("exposes width and grow as inline custom properties", () => {
		const { container } = renderSheet([inRow(section({ width: "12rem", grow: 2 }))]);
		const child = sheetRoot(container)?.firstElementChild
			?.firstElementChild as HTMLElement;
		expect(child?.style.getPropertyValue("--char-sheet-section-width")).toBe("12rem");
		expect(child?.style.getPropertyValue("--char-sheet-section-grow")).toBe("2");
	});

	it("sets only the key that is given", () => {
		const { container } = renderSheet([inRow(section({ grow: 0 }))]);
		const child = sheetRoot(container)?.firstElementChild
			?.firstElementChild as HTMLElement;
		expect(child?.style.getPropertyValue("--char-sheet-section-grow")).toBe("0");
		expect(child?.style.getPropertyValue("--char-sheet-section-width")).toBe("");
	});

	it("drops an invalid width or grow with a warning", () => {
		const { container } = renderSheet([inRow(section({ width: "1fr", grow: -1 }))]);
		const child = sheetRoot(container)?.firstElementChild
			?.firstElementChild as HTMLElement;
		expect(child.getAttribute("style")).toBeFalsy();
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("width"));
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("grow"));
	});
});

describe("a section's own width style", () => {
	it.each([
		["a width in styles", { styles: { width: "200px" } }, true],
		["a width key too", { styles: { width: "200px" }, width: "10rem" }, false],
	])("gives way to %s as the keys say", (_name, extra, expected) => {
		const { container } = renderSheet([section({ class: "t-s", ...extra })]);

		expect(
			container
				.querySelector(".char-sheet--t-s")
				?.classList.contains(styles["own-width"]),
		).toBe(expected);
	});
});

describe("orient_children", () => {
	it("defaults to vertical and can be set horizontal", () => {
		const { container } = renderSheet([
			section(),
			section({ orient_children: "horizontal" }),
		]);
		const [plain, horizontal] = Array.from(sheetRoot(container)?.children ?? []);
		expect(plain.classList.contains(styles["orient-vertical"])).toBe(true);
		expect(horizontal.classList.contains(styles["orient-horizontal"])).toBe(true);
	});

	it("falls back to vertical for an unknown value, with a warning", () => {
		const { container } = renderSheet([section({ orient_children: "diagonal" })]);
		expect(
			sheetRoot(container)?.firstElementChild?.classList.contains(
				styles["orient-vertical"],
			),
		).toBe(true);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("orient_children"));
	});
});

describe("validateSectionWidth", () => {
	it.each(["12rem", "200px", "1.5em", "0"])("accepts %s", (width) => {
		expect(validateSectionWidth(width, "test")).toBe(width);
	});

	it.each(["1fr", "minmax(0, 1fr)", "50%", "auto", "-2rem", "calc(1rem + 2px)", 3])(
		"rejects %s",
		(width) => {
			expect(validateSectionWidth(width, "test")).toBeUndefined();
		},
	);

	it("treats an absent width as the default without warning", () => {
		expect(validateSectionWidth(undefined, "test")).toBeUndefined();
		expect(warn).not.toHaveBeenCalled();
	});
});

describe("validateSectionGrow", () => {
	it.each([0, 1, 2.5])("accepts %s", (grow) => {
		expect(validateSectionGrow(grow, "test")).toBe(grow);
	});

	it.each([-1, "2", Number.NaN])("rejects %s", (grow) => {
		expect(validateSectionGrow(grow, "test")).toBeUndefined();
	});
});
