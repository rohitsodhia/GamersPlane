import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import styles from "./char-sheet.module.css";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";
import type { SheetSchema } from "./types";

beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

function renderSheet(elements: unknown[], mode: "edit" | "display" = "edit") {
	const schema = { schema_version: 1, elements } as SheetSchema;
	return render(
		<SheetValuesProvider mode={mode}>
			<SheetRenderer schema={schema} />
		</SheetValuesProvider>,
	);
}

describe("size", () => {
	it("defaults an input to full and honours an explicit size", () => {
		const { container } = renderSheet([
			{ type: "input", name: "a" },
			{ type: "input", name: "b", size: "xs" },
		]);
		expect(container.querySelector('[name="a"]')?.className).toContain(
			styles["size-full"],
		);
		expect(container.querySelector('[name="b"]')?.className).toContain(
			styles["size-xs"],
		);
	});

	it("sizes the display-mode value like its control", () => {
		const { container } = renderSheet(
			[
				{ type: "input", name: "a", size: "sm" },
				{ type: "select", name: "s", size: "lg", values: ["x"] },
			],
			"display",
		);
		const values = container.querySelectorAll(`.${styles["value"]}`);
		expect(values[0].className).toContain(styles["size-sm"]);
		expect(values[1].className).toContain(styles["size-lg"]);
	});

	it("leaves a select and a computed text at natural width without a size", () => {
		const { container } = renderSheet([
			{ type: "select", name: "s", values: ["x"] },
			{ type: "text", name: "t", formula: { op: "+", args: [1, 2] } },
		]);
		const sizeSelector = ["xs", "sm", "md", "lg", "full"]
			.map((size) => `.${styles[`size-${size}`]}`)
			.join(",");
		expect(container.querySelector(sizeSelector)).toBeNull();
	});

	const whole = (name: string, extra: object = {}) => ({
		type: "input",
		name,
		value_type: "int",
		...extra,
	});
	const classOf = (container: HTMLElement, name: string) =>
		container.querySelector(`[name="${name}"]`)?.className;

	it.each([
		[1, "xs"],
		[2, "xs"],
		[3, "sm"],
		[4, "sm"],
		[5, "md"],
		[undefined, "sm"],
		[0, "sm"],
		["2", "sm"],
	])("sizes a whole number input with maxlength %j as %s", (maxlength, size) => {
		const { container } = renderSheet([whole("n", { maxlength })]);
		expect(classOf(container, "n")).toContain(styles[`size-${size}`]);
	});

	it("takes a valid size over maxlength, and maxlength over an unknown size", () => {
		const { container } = renderSheet([
			whole("a", { maxlength: 2, size: "full" }),
			whole("b", { maxlength: 2, size: "huge" }),
		]);
		expect(classOf(container, "a")).toContain(styles["size-full"]);
		expect(classOf(container, "b")).toContain(styles["size-xs"]);
	});

	it("leaves a whole number to its column in a table, but not under a row", () => {
		const cell = (name: string) => whole(name, { maxlength: 2 });
		const { container } = renderSheet([
			{
				type: "grid",
				name: "g",
				content: [
					{
						type: "grid_row",
						key: "a",
						content: [
							cell("direct"),
							{ type: "group", content: [cell("grouped")] },
							{ type: "collapsible", name: "more", content: [cell("under")] },
						],
					},
				],
			},
			{
				type: "repeater",
				name: "r",
				row_layout: "row",
				columns: ["1fr"],
				content: [cell("repeated")],
			},
			{ type: "repeater", name: "s", content: [cell("stacked")] },
		]);

		for (const name of ["direct", "grouped", "repeated"]) {
			expect(classOf(container, name)).toContain(styles["size-full"]);
		}
		for (const name of ["under", "stacked"]) {
			expect(classOf(container, name)).toContain(styles["size-xs"]);
		}
	});

	// The set width itself is CSS, applied to these in a side-by-side group.
	it.each([
		[{ maxlength: 20 }, true, true],
		[{ maxlength: 21 }, true, false],
		[{}, true, false],
		[{ size: "xs" }, false, false],
		[{ value_type: "int", maxlength: 2 }, false, false],
	])(
		"marks input %j as default-width text: %s, short: %s",
		(extra, isDefault, isShort) => {
			const { container } = renderSheet(
				[{ type: "input", name: "a", ...extra }],
				"display",
			);
			const value = container.querySelector(`.${styles["value"]}`);
			expect(value?.classList.contains(styles["default-text"])).toBe(isDefault);
			expect(value?.classList.contains(styles["default-text--short"])).toBe(isShort);
		},
	);

	it("sizes a computed text and ignores size on a literal one", () => {
		const { container } = renderSheet([
			{ type: "text", name: "t", size: "md", formula: { op: "+", args: [1, 2] } },
			{ type: "text", text: "hi", size: "md" },
		]);
		expect(container.querySelectorAll(`.${styles["size-md"]}`)).toHaveLength(1);
	});
});
