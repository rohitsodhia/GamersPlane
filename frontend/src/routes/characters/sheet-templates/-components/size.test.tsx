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

	it("sizes a computed text and ignores size on a literal one", () => {
		const { container } = renderSheet([
			{ type: "text", name: "t", size: "md", formula: { op: "+", args: [1, 2] } },
			{ type: "text", text: "hi", size: "md" },
		]);
		expect(container.querySelectorAll(`.${styles["size-md"]}`)).toHaveLength(1);
	});
});
