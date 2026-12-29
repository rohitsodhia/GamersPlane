import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { matchHeaderCells } from "./header-match";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";
import type { SheetSchema } from "./types";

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

	it("continues from the column after a pinned header", () => {
		expect(matchHeaderCells([undefined, 3, undefined], 4, all)).toEqual([
			0,
			undefined,
			1,
			2,
		]);
	});

	it("skips cells that take no header, unless one is pinned there", () => {
		// The first and third cells are buttons.
		const takes = (cell: number) => cell !== 0 && cell !== 2;

		expect(matchHeaderCells([undefined, undefined], 4, takes)).toEqual([
			undefined,
			0,
			undefined,
			1,
		]);
		expect(matchHeaderCells([3], 4, takes)[2]).toBe(0);
	});

	it("leaves a column pinned by a later header to that header", () => {
		expect(matchHeaderCells([undefined, 1], 2, all)).toEqual([1, 0]);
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
