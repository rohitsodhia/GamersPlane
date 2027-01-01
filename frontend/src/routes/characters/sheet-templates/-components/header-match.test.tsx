import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cellAlign } from "./cell-align";
import styles from "./char-sheet.module.css";
import { matchHeaderCells } from "./header-match";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";
import type { SheetElement, SheetSchema } from "./types";

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
});
afterEach(() => {
	vi.unstubAllGlobals();
});

const renderSheet = (elements: unknown[]) =>
	render(
		<SheetValuesProvider mode="edit">
			<SheetRenderer schema={{ schema_version: 1, elements } as SheetSchema} />
		</SheetValuesProvider>,
	);

const input = (name: string) => ({ type: "input", name });
const head = (text: string, col?: number) => ({ type: "text", text, col });

describe("matchHeaderCells", () => {
	const all = () => true;
	const cells = (...types: string[]) => types.map((type) => ({ type }) as SheetElement);
	const inputs = (count: number) => cells(...Array(count).fill("input"));

	it("continues from the column after a pinned header", () => {
		expect(matchHeaderCells([undefined, 3, undefined], inputs(4), all)).toEqual([
			0,
			undefined,
			1,
			2,
		]);
	});

	it("skips cells that take no header, unless one is pinned there", () => {
		const row = cells("button", "input", "button", "input");
		const takes = (cell: SheetElement | undefined) => cell?.type !== "button";

		expect(matchHeaderCells([undefined, undefined], row, takes)).toEqual([
			undefined,
			0,
			undefined,
			1,
		]);
		expect(matchHeaderCells([3], row, takes)[2]).toBe(0);
	});

	it("leaves a column pinned by a later header to that header", () => {
		expect(matchHeaderCells([undefined, 1], inputs(2), all)).toEqual([1, 0]);
	});

	it("gives a collapsible no column, for headers in order or pinned", () => {
		const row = cells("input", "collapsible", "input");

		expect(matchHeaderCells([undefined, undefined], row, all)).toEqual([
			0,
			undefined,
			1,
		]);
		expect(matchHeaderCells([2], row, all)).toEqual([undefined, undefined, 0]);
		expect(matchHeaderCells([3], row, all)).toEqual([undefined, undefined, undefined]);
	});
});

describe("accessible names in tables", () => {
	it("names a field from its row label and its column's header, honouring col", () => {
		renderSheet([
			{
				type: "template_grid",
				name: "w",
				header: [head(""), head("Weapon"), head("Damage", 4)],
				items: [{ key: "a", label: "Main" }],
				template: [input("weapon"), input("bonus"), input("damage")],
			},
		]);

		expect(screen.getAllByRole("textbox")).toEqual([
			screen.getByRole("textbox", { name: "Main Weapon" }),
			screen.getByRole("textbox", { name: "Main" }),
			screen.getByRole("textbox", { name: "Main Damage" }),
		]);
	});

	it("leaves a group with its own label that name", () => {
		renderSheet([
			{
				type: "grid",
				name: "g",
				content: [
					{ type: "grid_header", content: [head(""), head("Score")] },
					{
						type: "grid_row",
						key: "a",
						content: [
							{ type: "label", text: "Strength" },
							{
								type: "group",
								content: [{ type: "label", text: "Own" }, input("x")],
							},
						],
					},
				],
			},
		]);

		expect(screen.getByRole("textbox", { name: "Own" })).toBeInTheDocument();
	});

	it("names the cell in a repeater's pinned column", () => {
		renderSheet([
			{
				type: "repeater",
				name: "r",
				row_layout: "row",
				columns: ["1fr", "1fr", "1fr"],
				header: [head("Weapon"), head("Damage", 3)],
				content: [input("weapon"), input("bonus"), input("damage")],
			},
		]);

		expect(screen.getByRole("textbox", { name: "Damage" })).toBe(
			screen.getAllByRole("textbox")[2],
		);
	});

	it("puts a repeater's header over the cell it names, past a leading button", () => {
		const repeater = {
			type: "repeater",
			name: "r",
			row_layout: "row",
			columns: ["2rem", "1fr", "1fr"],
			min: 1,
			header: [head("Weapon"), head("Damage")],
			content: [
				{ type: "button", label: "x", on_click: { row: "remove" } },
				input("weapon"),
				input("damage"),
			],
		};
		renderSheet([repeater]);

		expect(screen.getByText("Weapon").parentElement).toHaveStyle({ gridColumn: "2" });
		expect(screen.getByText("Damage").parentElement).toHaveStyle({ gridColumn: "3" });
		// The button is hidden at `min`, and its column stays.
		expect(screen.queryByRole("button", { name: "Remove row" })).toBeNull();
		const weapon = screen.getByRole("textbox", { name: "Weapon" });
		expect(weapon.previousElementSibling).not.toBeNull();
	});
});

describe("a collapsible among a table row's cells", () => {
	const region = {
		type: "collapsible",
		name: "more",
		content: [{ type: "input", name: "note" }],
	};

	it("shifts no repeater header onto a later track", () => {
		renderSheet([
			{
				type: "repeater",
				name: "r",
				row_layout: "row",
				columns: ["1fr", "1fr"],
				header: [head("Weapon"), head("Damage", 2)],
				content: [region, input("weapon"), input("damage")],
			},
		]);

		expect(screen.getByText("Weapon").parentElement).toHaveStyle({ gridColumn: "1" });
		expect(screen.getByText("Damage").parentElement).toHaveStyle({ gridColumn: "2" });
		expect(screen.getByRole("textbox", { name: "Weapon" })).toHaveAttribute(
			"name",
			"weapon",
		);
		expect(screen.getByRole("textbox", { name: "Damage" })).toHaveAttribute(
			"name",
			"damage",
		);
	});
});

describe("cellAlign", () => {
	const computed = { type: "text", formula: 1, name: "c" };
	const group = (...content: unknown[]) => ({ type: "group", content });
	const second = (cell: unknown) => cellAlign([input("a"), cell] as SheetElement[], 1);

	it.each([
		["a whole number input", { ...input("n"), value_type: "int" }, "center"],
		["a text input", input("t"), "start"],
		["a textarea", { type: "textarea", name: "t" }, "start"],
		["a checkbox", { type: "checkbox", name: "c" }, "center"],
		["a select", { type: "select", name: "s" }, "center"],
		["a literal text", head("x"), "center"],
		["a button", { type: "button" }, undefined],
		["a group of one checkbox", group({ type: "checkbox", name: "c" }), "center"],
		[
			"a group of one computed text and a literal",
			group(computed, head("x")),
			"center",
		],
		[
			"a group with its own label",
			group({ type: "label" }, { type: "checkbox", name: "c" }),
			"start",
		],
		[
			"a group of several controls",
			group({ type: "checkbox", name: "a" }, { type: "checkbox", name: "b" }),
			"start",
		],
	])("aligns %s", (_what, cell, expected) => {
		expect(second(cell)).toBe(expected);
	});

	it("starts the first column, which a collapsible doesn't take", () => {
		const check = { type: "checkbox", name: "c" };
		const cells = [{ type: "collapsible" }, check, check] as SheetElement[];

		expect(cellAlign(cells, 1)).toBe("start");
		expect(cellAlign(cells, 2)).toBe("center");
	});
});

describe("table header alignment", () => {
	const check = (name: string) => ({ type: "checkbox", name });
	const header = (text: string) => screen.getByText(text).parentElement;

	it("centers a grid header only when every row under it is centered", () => {
		renderSheet([
			{
				type: "grid",
				name: "g",
				content: [
					{
						type: "grid_header",
						content: [head("All"), head("Mixed"), head("Short"), head("None")],
					},
					{
						type: "grid_row",
						key: "a",
						content: [head("A"), check("x"), check("y")],
					},
					{ type: "grid_row", key: "b", content: [head("B"), check("x")] },
					{
						type: "grid_row",
						key: "c",
						content: [head("C"), input("x")],
					},
				],
			},
		]);

		// "All" sits over the first column.
		expect(header("All")).toHaveClass(styles["cell--start"]);
		expect(header("Mixed")).toHaveClass(styles["cell--start"]);
		expect(header("Short")).toHaveClass(styles["cell--center"]);
		expect(header("None")).toHaveClass(styles["cell--start"]);
	});

	it("follows the cell a repeater's header is matched to", () => {
		renderSheet([
			{
				type: "repeater",
				name: "r",
				row_layout: "row",
				columns: ["1fr", "1fr", "1fr"],
				header: [head("Weapon"), head("Equipped", 3)],
				content: [input("weapon"), input("bonus"), check("equipped")],
			},
		]);

		expect(header("Weapon")).toHaveClass(styles["cell--start"]);
		expect(header("Equipped")).toHaveClass(styles["cell--center"]);
	});

	it("marks each cell of a grid row and a repeater row", () => {
		renderSheet([
			{
				type: "grid",
				name: "g",
				content: [
					{ type: "grid_row", key: "a", content: [head("A"), check("in_grid")] },
				],
			},
			{
				type: "repeater",
				name: "r",
				row_layout: "row",
				columns: ["1fr", "1fr"],
				content: [input("first"), check("in_repeater")],
			},
		]);

		const cell = (name: string) => document.querySelector(`[name="${name}"]`);
		expect(screen.getByText("A")).toHaveClass(styles["cell--start"]);
		expect(cell("in_grid")?.parentElement).toHaveClass(styles["cell--center"]);
		expect(cell("first")).toHaveClass(styles["cell--start"]);
		expect(cell("in_repeater")?.parentElement).toHaveClass(styles["cell--center"]);
	});

	it("leaves a repeater without columns unaligned", () => {
		const { container } = renderSheet([
			{
				type: "repeater",
				name: "r",
				row_layout: "row",
				header: [head("Equipped")],
				content: [input("weapon"), check("equipped")],
			},
		]);

		expect(
			container.querySelector(`.${styles["cell--center"]}, .${styles["cell--start"]}`),
		).toBeNull();
	});
});

describe("a rich text box in a group", () => {
	it("takes its name from the group's first label", () => {
		renderSheet([
			{
				type: "group",
				content: [
					{ type: "label", text: "Backstory" },
					{ type: "textarea", name: "story", richtext: true },
					{ type: "label", text: "Optional" },
				],
			},
		]);

		return screen.findByRole("textbox", { name: "Backstory" });
	});
});
