import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveClickValue } from "./Button";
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

const ctx = 'button "seg"';
const from = (values: Record<string, unknown>) => (ref: string) => values[ref];
const noRefs = from({});

describe("resolveClickValue", () => {
	it("returns undefined and warns on a malformed formula (click is a no-op)", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const bad = { op: "bogus", args: [] } as unknown as Expr;
		expect(resolveClickValue(bad, noRefs, ctx)).toBeUndefined();
		expect(warn).toHaveBeenCalledWith(expect.stringContaining(ctx));
	});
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
	it("resolves a $(inner) segment in `set` from the sheet's values", async () => {
		const schema: SheetSchema = {
			schema_version: 1,
			elements: [
				{ type: "input", id: "f1", name: "pick" },
				{ type: "input", id: "f2", name: "hp" },
				{ type: "button", label: "Max", on_click: { set: "$(pick)", to: 10 } },
			],
		};
		render(
			<SheetValuesProvider initialValues={{ f1: "hp" }}>
				<SheetRenderer schema={schema} />
			</SheetValuesProvider>,
		);

		await userEvent.click(screen.getByRole("button", { name: "Max" }));

		const [pick, hp] = screen.getAllByRole("textbox");
		expect(pick).toHaveValue("hp");
		expect(hp).toHaveValue("10");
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
