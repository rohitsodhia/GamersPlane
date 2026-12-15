import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SheetElement } from "../-components/types";
import { ColumnsEditor, widestRowCells } from "./ColumnsEditor";

function setup(columns: string[], widestRow: number | null = null) {
	const onChange = vi.fn();
	render(<ColumnsEditor columns={columns} widestRow={widestRow} onChange={onChange} />);
	return { onChange, user: userEvent.setup() };
}

const track = (n: number) => screen.getByRole("textbox", { name: `Column ${n} size` });

describe("ColumnsEditor", () => {
	it("adds a track, and edits one on blur or Enter", async () => {
		const { onChange, user } = setup(["10rem", "1fr"]);
		expect(track(1)).toHaveAttribute("name", "grid_column_0");

		await user.click(screen.getByRole("button", { name: "Add column" }));
		expect(onChange).toHaveBeenLastCalledWith(["10rem", "1fr", "1fr"]);

		await user.clear(track(2));
		await user.type(track(2), "minmax(4rem, 1fr)");
		await user.tab();
		expect(onChange).toHaveBeenLastCalledWith(["10rem", "minmax(4rem, 1fr)"]);

		await user.clear(track(1));
		await user.type(track(1), "var(--char-sheet-label-col){Enter}");
		expect(onChange).toHaveBeenLastCalledWith(["var(--char-sheet-label-col)", "1fr"]);
	});

	it("reorders and removes tracks", async () => {
		const { onChange, user } = setup(["10rem", "3rem", "max-content"]);
		expect(screen.getByRole("button", { name: "Move column 1 up" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Move column 3 down" })).toBeDisabled();

		await user.click(screen.getByRole("button", { name: "Move column 1 down" }));
		expect(onChange).toHaveBeenLastCalledWith(["3rem", "10rem", "max-content"]);

		await user.click(screen.getByRole("button", { name: "Remove column 2" }));
		expect(onChange).toHaveBeenLastCalledWith(["10rem", "max-content"]);
	});

	it.each([
		["not a size", "wide", '"wide" is not an allowed track size.'],
		["calc()", "calc(1rem + 2px)", "not an allowed track size"],
		["empty", "", "Track is required."],
	])("shows an alert for a track that is %s and doesn't write it", async (_n, typed, message) => {
		const { onChange, user } = setup(["10rem", "1fr"]);

		await user.clear(track(2));
		if (typed) await user.type(track(2), typed);
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent(message);
		expect(track(2)).toHaveAttribute("aria-invalid", "true");
		expect(onChange).not.toHaveBeenCalled();
	});

	it("clears the alert once the track is fixed", async () => {
		const { onChange, user } = setup(["10rem"]);

		await user.clear(track(1));
		await user.type(track(1), "wide");
		await user.tab();
		expect(screen.getByRole("alert")).toBeInTheDocument();

		await user.clear(track(1));
		await user.type(track(1), "2fr");
		await user.tab();

		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		expect(onChange).toHaveBeenLastCalledWith(["2fr"]);
	});

	it("counts the tracks against the widest row", () => {
		const { rerender } = render(
			<ColumnsEditor columns={["a", "b"]} widestRow={3} onChange={vi.fn()} />,
		);
		expect(screen.getByText("2 tracks; the widest row has 3 cells.")).toBeVisible();

		rerender(
			<ColumnsEditor
				columns={["1fr", "1fr", "1fr"]}
				widestRow={3}
				onChange={vi.fn()}
			/>,
		);
		expect(screen.getByText("3 tracks, matching the widest row.")).toBeVisible();

		rerender(<ColumnsEditor columns={["1fr"]} widestRow={null} onChange={vi.fn()} />);
		expect(screen.getByText("1 track.")).toBeVisible();
	});
});

describe("widestRowCells", () => {
	const el = (node: unknown) => node as SheetElement;

	it("counts a template grid's synthesized label cell plus its template", () => {
		expect(
			widestRowCells(
				el({ type: "template_grid", items: [], template: [{}, {}], name: "g" }),
			),
		).toBe(3);
	});

	it("takes the longest custom row, ignoring the header", () => {
		expect(
			widestRowCells(
				el({
					type: "grid",
					name: "g",
					content: [
						{ type: "grid_header", content: [{}, {}, {}, {}] },
						{ type: "grid_row", key: "a", content: [{}, {}] },
						{ type: "grid_row", key: "b", content: [{}, {}, {}] },
					],
				}),
			),
		).toBe(3);
	});

	it("has nothing to compare for a custom table with no rows", () => {
		expect(widestRowCells(el({ type: "grid", name: "g", content: [] }))).toBeNull();
	});

	it("counts a repeater's row template", () => {
		expect(widestRowCells(el({ type: "repeater", name: "r", content: [{}, {}] }))).toBe(
			2,
		);
	});
});
