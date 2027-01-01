import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import styles from "./char-sheet.module.css";
import { SheetRenderer } from "./SheetRenderer";
import { SheetValuesProvider } from "./sheet-values";
import type { SheetSchema } from "./types";

function renderSheet(elements: unknown[]) {
	const schema = { schema_version: 1, elements } as SheetSchema;
	return render(
		<SheetValuesProvider mode="edit">
			<SheetRenderer schema={schema} />
		</SheetValuesProvider>,
	).container;
}

const label = { type: "label", text: "L" };
const input = (name: string, extra: object = {}) => ({ type: "input", name, ...extra });
const group = (id: string, ...content: object[]) => ({
	type: "group",
	class: `t-${id}`,
	content,
});

/** Which of the renderer's layout classes the group marked `id` carries. */
const marks = (container: HTMLElement, id: string) => {
	const element = container.querySelector(`.char-sheet--t-${id}`);
	return ["group--in-row", "group--in-row-multi", "group--short"].filter((name) =>
		element?.classList.contains(styles[name]),
	);
};

describe("group layout by place", () => {
	const row = (...content: object[]) => ({
		type: "section",
		orient_children: "horizontal",
		content,
	});

	it("marks labelled groups side by side, noting the ones with several controls", () => {
		const container = renderSheet([
			row(
				group("one", label, input("a", { value_type: "int" })),
				group("two", label, input("b"), input("c")),
				group("loop", label, { type: "loop", count: 2, content: [] }),
				group("bare", input("d")),
				{ type: "section", content: [group("column", label, input("e"))] },
			),
		]);

		expect(marks(container, "one")).toEqual(["group--in-row"]);
		expect(marks(container, "two")).toEqual(["group--in-row", "group--in-row-multi"]);
		expect(marks(container, "loop")).toEqual(["group--in-row", "group--in-row-multi"]);
		expect(marks(container, "bare")).toEqual([]);
		expect(marks(container, "column")).toEqual([]);
	});

	it.each([
		["a side-by-side repeater row", { row_layout: "row" }, ["group--in-row"]],
		["a side-by-side row with columns", { row_layout: "row", columns: ["1fr"] }, []],
	])("marks a group in %s accordingly", (_where, extra, expected) => {
		const container = renderSheet([
			{
				type: "repeater",
				name: "r",
				...extra,
				content: [group("g", label, input("a"))],
			},
		]);

		expect(marks(container, "g")).toEqual(expected);
	});

	it("keeps a short control beside its label in a column", () => {
		const int = { value_type: "int" };
		const container = renderSheet([
			group("int", label, input("a", int)),
			group("unit", label, input("b", int), { type: "text", text: "ft" }),
			group("check", label, { type: "checkbox", name: "c" }),
			group("computed", label, { type: "text", name: "d", formula: 1 }),
			group("text", label, input("e")),
			group("pair", label, input("f", int), input("g", int)),
		]);

		for (const id of ["int", "unit", "check", "computed"]) {
			expect(marks(container, id)).toEqual(["group--short"]);
		}
		expect(marks(container, "text")).toEqual([]);
		expect(marks(container, "pair")).toEqual([]);
	});
});

describe("boxed numbers", () => {
	const int = { value_type: "int" };
	const boxes = (container: HTMLElement, id: string) =>
		container
			.querySelector(`.char-sheet--t-${id}`)
			?.classList.contains(styles["group--number"]);

	it("marks a labelled group in a column that holds one number", () => {
		const container = renderSheet([
			group("int", label, input("a", int)),
			group("unit", label, input("b", int), { type: "text", text: "ft" }),
			group("computed", label, { type: "text", name: "c", formula: 1 }),
			group("check", label, { type: "checkbox", name: "d" }),
			group("text", label, input("e")),
			group("pair", label, input("f", int), input("g", int)),
			group("bare", input("h", int)),
			{
				type: "section",
				orient_children: "horizontal",
				content: [group("row", label, input("i", int))],
			},
			{
				type: "grid",
				name: "grid",
				content: [
					{
						type: "grid_row",
						key: "a",
						content: [group("cell", label, input("k", int))],
					},
				],
			},
		]);

		for (const id of ["int", "unit", "computed"]) {
			expect(boxes(container, id), id).toBe(true);
		}
		for (const id of ["check", "text", "pair", "bare", "row", "cell"]) {
			expect(boxes(container, id), id).toBe(false);
		}
	});

	it("marks a calculated value only when it is a number", () => {
		const computed = (id: string, formula: unknown) => ({
			type: "text",
			name: id,
			class: `t-${id}`,
			formula,
		});
		const container = renderSheet([
			computed("number", 3),
			computed("boolean", { op: ">", args: [2, 1] }),
		]);
		const marked = (id: string) =>
			container
				.querySelector(`.char-sheet--t-${id} > span`)
				?.classList.contains(styles["number-value"]);

		expect(marked("number")).toBe(true);
		expect(marked("boolean")).toBe(false);
	});

	// The CSS boxes the group's `.value` and leaves its `input` filled.
	it.each([
		["a viewer who can edit", true, "input"],
		["a viewer who can't", false, "span"],
	])("renders a live number for %s as the group's own %s", (_who, canEdit, tag) => {
		const schema = {
			schema_version: 1,
			elements: [group("g", label, input("a", { ...int, live: true }))],
		} as SheetSchema;
		const { container } = render(
			<SheetValuesProvider mode="display" onLiveSave={vi.fn()} canEditLive={canEdit}>
				<SheetRenderer schema={schema} />
			</SheetValuesProvider>,
		);

		const number = `.${styles["group--number"]}`;
		const value = container.querySelector(
			`${number} > input, ${number} > .${styles["value"]}`,
		);
		expect(value?.tagName.toLowerCase()).toBe(tag);
	});
});

describe("margins below a header bar", () => {
	const note = (id: string, extra: object = {}) => ({
		type: "text",
		text: id,
		class: `t-${id}`,
		...extra,
	});
	const header = (extra: object = {}) => ({ type: "header", text: "H", ...extra });
	const margined = (container: HTMLElement) =>
		[...container.querySelectorAll(`.${styles["below-header"]}`)].map(
			(element) => element.textContent,
		);

	it("covers what follows a bar, going by the latest one", () => {
		const container = renderSheet([
			{
				type: "section",
				content: [
					note("before"),
					header(),
					note("first"),
					header({ headerbar: false }),
					note("after-plain"),
					note("overlay", { styles: { position: "absolute" } }),
					header({ margin_content: false }),
					note("flush"),
					header(),
					note("last"),
				],
			},
		]);

		// The plain header is content too; neither bar after the first is.
		expect(margined(container)).toEqual(["first", "H", "after-plain", "last"]);
	});

	it("covers nothing outside a vertical section", () => {
		const container = renderSheet([
			header(),
			note("root"),
			{
				type: "section",
				orient_children: "horizontal",
				content: [header(), note("row")],
			},
		]);

		expect(margined(container)).toEqual([]);
	});
});
