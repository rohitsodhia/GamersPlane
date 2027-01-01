import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { autoTable } from "./auto-columns";
import styles from "./char-sheet.module.css";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";
import type { SheetElement, SheetSchema } from "./types";

const LABEL = "fit-content(var(--char-sheet-table-label-col))";
const TEXT = "minmax(7rem, 1fr)";
const CONTENT = "fit-content(10rem)";

const el = (node: unknown) => node as SheetElement;
const input = (extra: object = {}) => ({ type: "input", name: "v", ...extra });
const int = (maxlength?: number) => input({ value_type: "int", maxlength });
const literal = (text: string, extra: object = {}) => ({
	type: "text",
	text,
	...extra,
});
const computed = (extra: object = {}) => ({
	type: "text",
	name: "c",
	formula: 1,
	...extra,
});
const group = (...content: object[]) => ({ type: "group", content });
const ownLabel = { type: "label", text: "Own" };

const repeater = (content: object[], extra: object = {}) =>
	el({ type: "repeater", name: "r", content, ...extra });
const grid = (rows: object[][], header?: object[]) =>
	el({
		type: "grid",
		name: "g",
		content: [
			...(header ? [{ type: "grid_header", content: header }] : []),
			...rows.map((content, i) => ({ type: "grid_row", key: `k${i}`, content })),
		],
	});

const tracks = (node: SheetElement) => autoTable(node).columns.map((c) => c.track);

describe("autoTable", () => {
	it.each([
		["a text input", input(), TEXT],
		["a textarea", { type: "textarea", name: "t" }, TEXT],
		[
			"a rich textarea",
			{ type: "textarea", name: "t", richtext: true },
			"minmax(15rem, 1fr)",
		],
		["computed text", computed(), CONTENT],
		["literal text past the first column", literal("ft"), CONTENT],
		["a checkbox", { type: "checkbox", name: "c" }, "min-content"],
		["a button", { type: "button", label: "x" }, "max-content"],
		["a nested section", { type: "section", content: [] }, "minmax(10rem, 1fr)"],
		["a full-size select", { type: "select", name: "s", size: "full" }, TEXT],
		["a group of one field", group(input(), literal("ft")), TEXT],
		["a labelled group", group(ownLabel, int(2)), "max-content"],
		["a group of several fields", group(int(2), int(2)), "max-content"],
		[
			"a labelled group with a text field",
			group(ownLabel, input()),
			"minmax(max-content, 1fr)",
		],
	])("gives %s its track", (_name, cell, track) => {
		expect(tracks(repeater([input(), cell]))[1]).toBe(track);
	});

	it.each([
		["a short whole number", int(2), "2.5rem"],
		["an input's own size", input({ value_type: "int", size: "lg" }), "12.5rem"],
		["sized computed text", computed({ size: "md" }), "6.25rem"],
	])("holds %s to its width, or the header's longest word", (_name, cell, width) => {
		expect(autoTable(repeater([cell])).columns[0]).toMatchObject({
			track: "min-content",
			custom: `minmax(${width}, min-content)`,
		});
	});

	it("leaves a select's width to the browser, whatever its options", () => {
		const values = ["Bludgeoning, piercing, and slashing"];
		const node = repeater([{ type: "select", name: "s", values }]);

		expect(autoTable(node).columns[0]).toMatchObject({
			track: CONTENT,
			custom: CONTENT,
		});
	});

	it("treats literal text in the first column as a row label", () => {
		expect(tracks(grid([[literal("Strength"), int(2)]]))[0]).toBe(LABEL);
	});

	it("takes the neediest cell of each column across a grid's rows", () => {
		const node = grid([
			[literal("a"), int(2), { type: "checkbox", name: "c" }, group(ownLabel, int(2))],
			[input(), int(6), computed(), input()],
		]);

		expect(autoTable(node).columns.map((c) => c.custom)).toEqual([
			TEXT,
			"minmax(6.25rem, min-content)",
			CONTENT,
			// Flexible, and still wide enough for the labelled group.
			"minmax(max-content, 1fr)",
		]);
	});

	it("gives no column to a collapsible, and one to a trailing add button", () => {
		const content = [input(), { type: "collapsible", name: "n", content: [] }];

		expect(tracks(repeater(content))).toEqual([TEXT]);
		expect(tracks(repeater(content, { add_button_pos: "row-end" }))).toEqual([
			TEXT,
			"max-content",
		]);

		// A template that places its own add button gets no trailing one.
		const add = { type: "button", label: "+", on_click: { row: "add" } };
		expect(tracks(repeater([input(), add], { add_button_pos: "row-end" }))).toEqual([
			TEXT,
			"max-content",
		]);
	});

	it("counts columns that only a header reaches, and places pinned ones", () => {
		const node = grid(
			[[literal("a"), int(2)]],
			[literal(""), literal("x"), literal("far", { col: 4 })],
		);
		const { columns, headerColumns } = autoTable(node);

		expect(columns).toHaveLength(4);
		expect(headerColumns).toEqual([0, 1, 3]);
	});

	it("puts a repeater's headers past its buttons", () => {
		const node = repeater([{ type: "button", label: "x" }, input()], {
			header: [literal("Name")],
		});

		expect(autoTable(node).headerColumns).toEqual([1]);
	});

	it.each([
		["text", computed({ roll: { dice: "1d20" } }), true],
		["text in a group", group(computed({ roll: { dice: "1d20" } })), true],
		[
			"a placed icon",
			computed({ roll: { dice: "1d20", icon: { y: "start" } } }),
			false,
		],
	])(
		"leaves roll room for %s only where the icon isn't placed",
		(_name, cell, room) => {
			expect(autoTable(repeater([cell])).columns[0].rollRoom).toBe(room);
		},
	);

	it("leaves roll room beside a template grid's rollable row labels", () => {
		const node = el({
			type: "template_grid",
			name: "t",
			label_roll: { dice: "1d20" },
			items: [],
			template: [int(2)],
		});

		expect(autoTable(node).columns.map((c) => c.rollRoom)).toEqual([true, false]);
	});
});

describe("table widths in the renderer", () => {
	beforeEach(() => {
		vi.stubGlobal("matchMedia", () => ({
			matches: false,
			addEventListener() {},
			removeEventListener() {},
		}));
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const renderTable = (node: SheetElement) =>
		render(
			<SheetValuesProvider mode="edit">
				<SheetRenderer
					schema={{ schema_version: 1, elements: [node] } as SheetSchema}
				/>
			</SheetValuesProvider>,
		).container;

	const table = (container: HTMLElement) =>
		container.querySelector<HTMLElement>(
			`.${styles["repeater"]}, .${styles["grid"]}`,
		) as HTMLElement;

	it.each([
		["a table repeater", { row_layout: "table" }, `${TEXT} min-content`],
		["a row repeater", { row_layout: "row" }, ""],
		[
			"a table repeater with no valid columns",
			{ row_layout: "table", columns: ["nope"] },
			`${TEXT} min-content`,
		],
	])("lays out %s", (_name, extra, expected) => {
		const element = table(renderTable(repeater([input(), int(2)], extra)));

		expect(element.style.gridTemplateColumns).toBe(expected);
		expect(element.classList.contains(styles["repeater--grid"])).toBe(expected !== "");
	});

	it("marks cells only where the widths are automatic", () => {
		const cells = [
			literal("a"),
			{ type: "collapsible", name: "n", content: [] },
			computed({ roll: { dice: "1d20" } }),
		];
		const header = [literal("L"), literal("R")];
		const auto = renderTable(grid([cells], header));
		const marked = auto.querySelectorAll(`.${styles["cell--roll-room"]}`);

		// The header over the rolled column and its cell.
		expect(marked).toHaveLength(2);
		expect(auto.querySelectorAll(`.${styles["cell--auto"]}`)).toHaveLength(2);

		const authored = renderTable(
			el({ ...grid([cells], header), columns: ["1fr", "1fr"] }),
		);
		expect(authored.querySelector(`.${styles["cell--auto"]}`)).toBeNull();
		expect(authored.querySelector(`.${styles["cell--roll-room"]}`)).toBeNull();
	});
});
