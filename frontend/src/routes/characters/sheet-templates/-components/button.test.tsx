import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Expr } from "./formula";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";
import type { SheetSchema } from "./types";

// A malformed formula DEV-warns; silence it so only real failures surface.
beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

describe("Button without on_click", () => {
	it("renders no button and does not throw", () => {
		const schema = {
			schema_version: 1,
			elements: [{ type: "button", label: "Broken" }],
		} as unknown as SheetSchema;
		expect(() =>
			render(
				<SheetValuesProvider initialValues={{}}>
					<SheetRenderer schema={schema} />
				</SheetValuesProvider>,
			),
		).not.toThrow();
		expect(screen.queryByRole("button")).toBeNull();
	});
});

describe("Button set action", () => {
	it("leaves the field unchanged when `to` is malformed", async () => {
		const schema: SheetSchema = {
			schema_version: 1,
			elements: [
				{ type: "input", id: "f1", name: "hp" },
				{
					type: "button",
					label: "Max",
					on_click: { set: "hp", to: { op: "bogus", args: [] } as unknown as Expr },
				},
			],
		};
		render(
			<SheetValuesProvider initialValues={{ f1: "7" }}>
				<SheetRenderer schema={schema} />
			</SheetValuesProvider>,
		);

		await userEvent.click(screen.getByRole("button", { name: "Max" }));

		expect(screen.getByRole("textbox")).toHaveValue("7");
	});

	it("names a $(inner) segment from a whole number field, in a formula and in `set`", async () => {
		const schema: SheetSchema = {
			schema_version: 1,
			elements: [
				{ type: "input", id: "f1", name: "level", value_type: "int" },
				{
					type: "template_grid",
					name: "levels",
					items: [{ key: "1", label: "1st" }],
					template: [{ type: "input", name: "slots" }],
				},
				{ type: "text", name: "out", formula: { ref: "levels.$(level).slots" } },
				{
					type: "button",
					label: "Fill",
					on_click: { set: "levels.$(level).slots", to: 4 },
				},
			],
		};
		render(
			<SheetValuesProvider initialValues={{}}>
				<SheetRenderer schema={schema} />
			</SheetValuesProvider>,
		);
		const [level, slots] = screen.getAllByRole("textbox");

		await userEvent.type(level, "1");
		await userEvent.click(screen.getByRole("button", { name: "Fill" }));

		expect(slots).toHaveValue("4");
		expect(screen.getByText("4")).toBeInTheDocument();
	});
});
