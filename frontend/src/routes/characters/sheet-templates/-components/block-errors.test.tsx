import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SheetRenderer } from "./SheetRenderer";
import { type ScopeValues, SheetValuesProvider } from "./sheet-values";
import type { SheetSchema } from "./types";

const MESSAGE = "This block can't be shown.";

beforeEach(() => {
	// React reports every caught render error.
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

const sheet = (elements: unknown[], design = false, values?: ScopeValues) => (
	<SheetValuesProvider mode={design ? "edit" : "display"} initialValues={values}>
		<SheetRenderer
			schema={{ schema_version: 1, elements } as SheetSchema}
			design={design}
		/>
	</SheetValuesProvider>
);

const neighbour = { type: "text", text: "Still here" };

describe("a block the renderer can't handle", () => {
	it.each([
		["a select with no values", { type: "select", name: "s" }, 1],
		["a numeric class", { type: "text", text: "x", class: 5 }, 1],
		["an object stored for a text field", { type: "input", name: "obj" }, 1],
		["a null child", null, 1],
		["a non-string style", { type: "text", text: "x", styles: { padding: 5 } }, 0],
		[
			"an inherited style name",
			{ type: "text", text: "x", styles: { constructor: "x" } },
			0,
		],
		["a repeater with no content", { type: "repeater", name: "r" }, 0],
		["a loop with no content", { type: "loop", count: 2 }, 0],
	])("doesn't take its neighbours with it: %s", (_case, broken, messages) => {
		render(
			sheet([{ type: "section", content: [broken, neighbour] }], false, {
				obj: { a: "1" },
				r: [{}],
			}),
		);

		expect(screen.getByText("Still here")).toBeInTheDocument();
		expect(screen.queryAllByText(MESSAGE)).toHaveLength(messages);
	});

	it("replaces only the table row that can't be read", () => {
		render(
			sheet([
				{
					type: "grid",
					name: "g",
					content: [
						{ type: "grid_row", key: "a", class: 5, content: [] },
						{ type: "grid_row", key: "b", content: [neighbour] },
					],
				},
			]),
		);

		expect(screen.getByText("Still here")).toBeInTheDocument();
		expect(screen.getByText(MESSAGE)).toBeInTheDocument();
	});

	it("can be selected on the builder canvas, and comes back once fixed", () => {
		const broken = { type: "select", name: "s" };
		const { rerender } = render(sheet([broken], true));

		expect(screen.getByText(MESSAGE)).toHaveAttribute("data-sheet-node", "elements.0");

		rerender(sheet([{ ...broken, values: ["a"] }], true));

		expect(screen.queryByText(MESSAGE)).toBeNull();
		expect(screen.getByRole("button")).toBeInTheDocument();
	});
});
