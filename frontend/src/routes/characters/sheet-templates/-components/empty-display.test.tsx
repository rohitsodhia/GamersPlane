import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import styles from "./char-sheet.module.css";
import { SheetRenderer } from "./SheetRenderer";
import {
	type ScopeValues,
	type SheetMode,
	type SheetStore,
	SheetValuesProvider,
	useSheetStore,
} from "./sheet-values";
import type { SheetSchema } from "./types";

/** Loosely typed, so a case can hold a rich text document. */
type Values = Record<string, unknown>;

interface Options {
	values?: Values;
	mode?: SheetMode;
	design?: boolean;
	probe?: ReactNode;
}

function Probe({ onStore }: { onStore: (store: SheetStore) => void }) {
	onStore(useSheetStore());
	return null;
}

function renderSheet(
	elements: unknown[],
	{ values, mode = "display", design, probe }: Options = {},
) {
	const schema = { schema_version: 1, elements } as SheetSchema;
	return render(
		<SheetValuesProvider
			mode={mode}
			initialValues={values as ScopeValues}
			canEditLive
			onLiveSave={async () => {}}
		>
			{probe}
			<SheetRenderer schema={schema} design={design} />
		</SheetValuesProvider>,
	);
}

const input = (name: string, extra: object = {}) => ({ type: "input", name, ...extra });
const text = (value: string) => ({ type: "text", text: value });
const toggle = (target = "more") => ({
	type: "collapsible-toggle",
	target,
	label: "More",
});
const region = (...content: object[]) => ({
	type: "collapsible",
	name: "more",
	content,
});

const emptied = (button: HTMLElement) =>
	button.classList.contains(styles["collapsible-toggle--empty"]);

/** Whether a collapsible holding `content` is left out, along with its toggle. */
function hidden(content: object[], options?: Options) {
	const { unmount } = renderSheet([toggle(), region(...content)], options);
	// The first is the one outside; `content` may hold toggles of its own.
	const [button] = screen.getAllByRole("button", { name: "More" });
	const gone = document.getElementById(button.getAttribute("aria-controls") as string);
	const result = emptied(button);
	expect(gone == null).toBe(result);
	unmount();
	return result;
}

const rich = (...content: object[]) => ({ type: "doc", content });
const paragraph = (value?: string) => ({
	type: "paragraph",
	content: value ? [{ type: "text", text: value }] : [],
});
const notes = { type: "textarea", name: "a", richtext: true };
const select = {
	type: "select",
	name: "a",
	values: [{ value: "x", label: "Ex" }],
};
const check = { type: "checkbox", name: "a" };
const repeater = {
	type: "repeater",
	name: "list",
	header: [text("Item")],
	content: [input("a"), check],
};
const table = {
	type: "template_grid",
	name: "t",
	header: [text("Score")],
	items: [{ key: "str", label: "Strength" }],
	template: [input("a")],
};

describe("collapsible with nothing filled in", () => {
	it.each<[string, object, Values]>([
		["an unset text box", input("a"), {}],
		["blank text", input("a"), { a: "  " }],
		[
			"an empty rich value left in a plain text area",
			{ type: "textarea", name: "a" },
			{ a: rich(paragraph()) },
		],
		["an empty rich paragraph", notes, { a: rich(paragraph()) }],
		["a value no option matches", select, { a: "gone" }],
		["an unchecked box", check, { a: false }],
		["a repeater with no rows", repeater, {}],
		["a repeater with only blank rows", repeater, { list: [{}, { a: "" }] }],
		["an unfilled table with its labels", table, {}],
		[
			"fields nested in sections and groups",
			{
				type: "section",
				content: [
					{ type: "group", content: [{ type: "label", text: "A" }, input("a")] },
				],
			},
			{},
		],
	])("is hidden for %s", (_, node, values) => {
		expect(hidden([node], { values })).toBe(true);
	});

	it.each<[string, object, Values]>([
		["text", input("a"), { a: "Hi" }],
		["a zero", input("a", { value_type: "int" }), { a: 0 }],
		["an unchanged default", input("a", { default: "d10" }), {}],
		["rich text", notes, { a: rich(paragraph("Hi")) }],
		["a picture in rich text", notes, { a: rich({ type: "image" }) }],
		["a chosen option", select, { a: "x" }],
		["a checked box", check, { a: true }],
		["a filled repeater row", repeater, { list: [{}, { a: "Rope" }] }],
		["a filled table cell", table, { t: { str: { a: "18" } } }],
	])("is shown for %s", (_, node, values) => {
		expect(hidden([node], { values })).toBe(false);
	});

	it.each<[string, object[]]>([
		["a live field", [input("a", { live: true })]],
		[
			"a live field in a repeater with no rows",
			[{ type: "repeater", name: "list", content: [input("a", { live: true })] }],
		],
		["literal text", [input("a"), text("Bring rope.")]],
		[
			"a computed value",
			[input("a"), { type: "text", name: "sum", formula: { ref: "a" } }],
		],
		[
			"a button",
			[input("a"), { type: "button", label: "Go", on_click: { set: "a", to: 1 } }],
		],
		["a loop", [input("a"), { type: "loop", count: 2, content: [] }]],
		["a roll", [{ type: "group", roll: { dice: "1d6" }, content: [input("a")] }]],
		["no fields", [{ type: "label", text: "Nothing here" }]],
	])("is shown when it holds %s", (_, content) => {
		expect(hidden(content)).toBe(false);
	});

	it("counts the template's row labels as a roll when they have one", () => {
		expect(hidden([{ ...table, label_roll: { dice: "1d20" } }])).toBe(false);
	});

	it("ignores a toggle for a region inside it, and a row's add button", () => {
		const inner = { type: "collapsible", name: "inner", content: [input("b")] };
		expect(hidden([toggle("inner"), inner])).toBe(true);
		expect(hidden([input("a"), toggle("elsewhere")])).toBe(false);
		expect(
			hidden(
				[
					{
						type: "repeater",
						name: "list",
						content: [
							toggle("inner"),
							inner,
							{ type: "button", label: "Drop", on_click: { row: "remove" } },
						],
					},
				],
				{ values: { list: [{}] } },
			),
		).toBe(true);
	});

	it("is shown outside display mode, as on the builder canvas", () => {
		expect(hidden([input("a")], { mode: "edit" })).toBe(false);
		expect(hidden([input("a")], { design: true })).toBe(false);
	});

	it("decides row by row, keeping the hidden toggle in place", () => {
		const { container } = renderSheet(
			[
				{
					type: "repeater",
					name: "talents",
					content: [toggle(), input("rank"), region(input("note"))],
				},
			],
			{ values: { talents: [{}, { note: "Grit" }] } },
		);
		const [first, second] = screen.getAllByRole("button", { name: "More" });

		expect(emptied(first)).toBe(true);
		expect(emptied(second)).toBe(false);
		expect(container.querySelectorAll("[data-open]")).toHaveLength(1);
	});

	it("follows the value as it changes", () => {
		let store: SheetStore | undefined;
		renderSheet([toggle(), region(input("a"))], {
			probe: <Probe onStore={(s) => (store = s)} />,
		});
		const button = screen.getByRole("button", { name: "More" });

		act(() => store?.set(["a"], "Rope"));
		expect(emptied(button)).toBe(false);
		act(() => store?.set(["a"], ""));
		expect(emptied(button)).toBe(true);
	});

	it("leaves a toggle with no target alone", () => {
		renderSheet([toggle("nowhere")]);
		expect(emptied(screen.getByRole("button", { name: "More" }))).toBe(false);
	});
});

describe("unchecked box in display mode", () => {
	const box = (extra: object = {}) => ({ type: "checkbox", name: "a", ...extra });

	it("is named as unchecked, by its group label when it has one", () => {
		renderSheet([
			{ type: "group", content: [{ type: "label", text: "Inspired" }, box()] },
		]);
		expect(
			screen.getByRole("img", { name: "Inspired Not checked" }),
		).toBeInTheDocument();
	});

	it("is named by its row and column in a table", () => {
		renderSheet([
			{
				type: "template_grid",
				name: "t",
				header: [text("Skill"), text("Prof?")],
				items: [{ key: "climb", label: "Climb" }],
				template: [box()],
			},
		]);
		expect(
			screen.getByRole("img", { name: "Climb Prof? Not checked" }),
		).toBeInTheDocument();
	});

	it("leaves a checked or live box as it was", () => {
		renderSheet([box(), { type: "checkbox", name: "b", live: true }], {
			values: { a: true },
		});
		expect(screen.queryByRole("img")).not.toBeInTheDocument();
		expect(screen.getByRole("checkbox")).not.toBeChecked();
	});
});
