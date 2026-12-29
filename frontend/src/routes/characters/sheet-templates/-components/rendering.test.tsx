import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";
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
