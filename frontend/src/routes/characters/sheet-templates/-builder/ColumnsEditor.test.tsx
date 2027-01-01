import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SheetElement } from "../-components/types";
import { ColumnsEditor, widestRowCells } from "./ColumnsEditor";

function setup(columns: string[], widestRow: number | null = null) {
	const onChange = vi.fn();
	render(
		<ColumnsEditor
			columns={columns}
			automatic={[]}
			isTable
			widestRow={widestRow}
			onChange={onChange}
		/>,
	);
	return { onChange, user: userEvent.setup() };
}

const track = (n: number) => screen.getByRole("textbox", { name: `Column ${n} size` });

function Stateful({ initial }: { initial: string[] }) {
	const [columns, setColumns] = useState(initial);
	return (
		<ColumnsEditor
			columns={columns}
			automatic={[]}
			isTable
			widestRow={null}
			onChange={setColumns}
		/>
	);
}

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

	it("keeps a row's input and rejected text when a row like it above is removed", async () => {
		render(<Stateful initial={["1fr", "1fr"]} />);
		const user = userEvent.setup();
		const second = track(2);
		await user.clear(second);
		await user.type(second, "banana");
		await user.tab();

		await user.click(screen.getByRole("button", { name: "Remove column 1" }));

		expect(track(1)).toBe(second);
		expect(second).toHaveValue("banana");
		expect(screen.getByRole("alert")).toHaveTextContent('"banana"');
	});

	it.each([
		["not a size", "wide", '"wide" is not an allowed track size.'],
		["empty", "", "Track is required."],
	])(
		"shows an alert for a track that is %s and doesn't write it",
		async (_n, typed, message) => {
			const { onChange, user } = setup(["10rem", "1fr"]);

			await user.clear(track(2));
			if (typed) await user.type(track(2), typed);
			await user.tab();

			expect(screen.getByRole("alert")).toHaveTextContent(message);
			expect(track(2)).toHaveAttribute("aria-invalid", "true");
			expect(onChange).not.toHaveBeenCalled();
		},
	);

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
		const editor = (columns: string[], widestRow: number | null) => (
			<ColumnsEditor
				columns={columns}
				automatic={[]}
				isTable
				widestRow={widestRow}
				onChange={vi.fn()}
			/>
		);
		const { rerender } = render(editor(["a", "b"], 3));
		expect(screen.getByText("2 tracks; the widest row has 3 cells.")).toBeVisible();

		rerender(editor(["1fr", "1fr", "1fr"], 3));
		expect(screen.getByText("3 tracks, matching the widest row.")).toBeVisible();

		rerender(editor(["1fr"], null));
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

	it("counts no column for a collapsible, in any kind of table", () => {
		const cells = [{}, { type: "collapsible" }];

		expect(widestRowCells(el({ type: "repeater", name: "r", content: cells }))).toBe(1);
		expect(
			widestRowCells(
				el({ type: "template_grid", name: "g", items: [], template: cells }),
			),
		).toBe(2);
		expect(
			widestRowCells(
				el({
					type: "grid",
					name: "g",
					content: [{ type: "grid_row", key: "a", content: cells }],
				}),
			),
		).toBe(1);
	});
});
