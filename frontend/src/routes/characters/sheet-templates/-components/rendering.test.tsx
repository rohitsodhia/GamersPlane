import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SheetRenderer } from "./SheetRenderer";
import {
	type SheetMode,
	type SheetStore,
	SheetValuesProvider,
	useSheetStore,
} from "./sheet-values";
import type { SheetSchema } from "./types";

afterEach(() => {
	vi.restoreAllMocks();
});

const renderSheet = (elements: unknown[]) =>
	render(
		<SheetValuesProvider>
			<SheetRenderer schema={{ schema_version: 1, elements } as SheetSchema} />
		</SheetValuesProvider>,
	);

describe("a calculated number", () => {
	const computed = (name: string, formula: unknown, format?: string) => ({
		type: "text",
		name,
		formula,
		format,
	});

	it("is shown without floating-point noise, and integers in full", () => {
		const tenth = { op: "*", args: [3, 0.1] };
		renderSheet([
			computed("a", tenth),
			computed("b", tenth, "signed"),
			computed("c", 12345678901234),
		]);

		expect(screen.getByText("0.3")).toBeInTheDocument();
		expect(screen.getByText("+0.3")).toBeInTheDocument();
		expect(screen.getByText("12345678901234")).toBeInTheDocument();
	});
});

let store: SheetStore;
function StoreProbe() {
	store = useSheetStore();
	return null;
}

describe("repeating rows", () => {
	const renderRows = (
		rows: string[],
		{ mode, ...limits }: { mode?: SheetMode; min?: number; max?: number } = {},
	) =>
		render(
			<SheetValuesProvider
				mode={mode}
				initialValues={{ r: rows.map((qty) => ({ q: qty })) }}
			>
				<SheetRenderer
					schema={{
						schema_version: 1,
						elements: [
							{
								type: "repeater",
								id: "r",
								name: "items",
								...limits,
								content: [
									{ type: "input", id: "q", name: "qty" },
									{ type: "button", label: "Drop", on_click: { row: "remove" } },
								],
							},
						],
					}}
				/>
				<StoreProbe />
			</SheetValuesProvider>,
		);

	const shown = () =>
		screen.getAllByRole("textbox").map((el) => (el as HTMLInputElement).value);
	const removeButtons = () => screen.queryAllByRole("button", { name: "Remove row" });
	const addButton = () => screen.queryByRole("button", { name: "Add" });

	it("keep each value in its own row when a middle row is removed and one added", async () => {
		renderRows(["a", "b", "c"]);

		await userEvent.click(removeButtons()[1]);
		expect(shown()).toEqual(["a", "c"]);
		expect(store.snapshot()).toEqual({ r: [{ q: "a" }, { q: "c" }] });

		await userEvent.click(screen.getByRole("button", { name: "Add" }));
		expect(shown()).toEqual(["a", "c", ""]);
		expect(store.snapshot()).toEqual({ r: [{ q: "a" }, { q: "c" }, {}] });
	});

	it("can't be removed below min or added past max", async () => {
		renderRows(["a"], { min: 1, max: 2 });
		expect(removeButtons()).toHaveLength(0);

		await userEvent.click(screen.getByRole("button", { name: "Add" }));

		expect(shown()).toEqual(["a", ""]);
		expect(removeButtons()).toHaveLength(2);
		expect(addButton()).toBeNull();
	});

	it("have no add or remove in display mode", () => {
		renderRows(["a", "b"], { mode: "display" });

		expect(screen.getByText("b")).toBeInTheDocument();
		expect(screen.queryByRole("button")).toBeNull();
	});
});

describe("blank ids", () => {
	it("don't become duplicate React keys", () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const fields = () => [
			{ type: "input", id: "", name: "a" },
			{ type: "input", id: "", name: "b" },
		];
		renderSheet([
			{ type: "section", content: fields() },
			{ type: "repeater", name: "r", header: fields(), content: fields() },
			{
				type: "grid",
				name: "g",
				content: [
					{ type: "grid_header", content: fields() },
					{ type: "grid_row", key: "k", content: fields() },
				],
			},
		]);

		expect(error).not.toHaveBeenCalled();
	});
});
