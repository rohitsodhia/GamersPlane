import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NodePath } from "../-components/node-path";
import type { SheetSchema } from "../-components/types";
import { Inspector, InspectorLists } from "./Inspector";
import type { OpResult } from "./tree-ops";

const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

function setup(schema: SheetSchema, selection: NodePath) {
	const onSetKey = vi.fn();
	const onOpenCode = vi.fn();
	// Runs the op the way the builder's `apply` does, keeping what it produced.
	const edits: OpResult[] = [];
	const onEdit = vi.fn((run: () => OpResult) => {
		edits.push(run());
	});
	const ui = (current: SheetSchema) => (
		<>
			<Inspector
				schema={current}
				selection={selection}
				onSetKey={onSetKey}
				onEdit={onEdit}
			/>
			<InspectorLists
				schema={current}
				selection={selection}
				onSetKey={onSetKey}
				onOpenCode={onOpenCode}
			/>
		</>
	);
	const { rerender } = render(ui(schema));
	// Stands in for the page applying a committed key back to the document.
	const rerenderWith = (key: string, value: unknown) => {
		const elements = [...(schema.elements as object[])];
		elements[0] = { ...elements[0], [key]: value };
		rerender(ui({ ...schema, elements } as SheetSchema));
	};
	return {
		onSetKey,
		onEdit,
		edits,
		onOpenCode,
		rerenderWith,
		rerenderAll: (next: SheetSchema) => rerender(ui(next)),
		user: userEvent.setup(),
	};
}

const HEADER = layout({ type: "header", text: "Stats" });
const FIRST: NodePath = ["elements", 0];

const openAdvanced = (user: ReturnType<typeof userEvent.setup>) =>
	user.click(screen.getByText("Advanced"));

describe("text fields", () => {
	it("commit on blur, and on Enter, under a descriptive name", async () => {
		const { onSetKey, user } = setup(HEADER, FIRST);
		const field = screen.getByLabelText("Text");
		expect(field).toHaveAttribute("name", "builder_header_text");

		await user.clear(field);
		await user.type(field, "Skills");
		expect(onSetKey).not.toHaveBeenCalled();
		await user.tab();
		expect(onSetKey).toHaveBeenLastCalledWith("text", "Skills");

		await user.clear(field);
		await user.type(field, "Gear{Enter}");
		expect(onSetKey).toHaveBeenLastCalledWith("text", "Gear");
	});

	it("rejects an empty required field with a visible error", async () => {
		const { onSetKey, user } = setup(HEADER, FIRST);

		await user.clear(screen.getByLabelText("Text"));
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent("Text is required.");
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("drops an optional key when emptied", async () => {
		const { onSetKey, user } = setup(
			layout({ type: "header", text: "Stats", class: "big" }),
			FIRST,
		);

		await user.clear(screen.getByLabelText("CSS classes"));
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("class", undefined);
	});
});

describe("focus after a commit", () => {
	// The mock never feeds the value back, so re-render with it, as the page does.
	it.each([
		["text field", HEADER, "Text", "text", "Skills", "Skills{Enter}"],
		[
			"number field",
			layout({ type: "section", content: [] }),
			"Grow",
			"grow",
			2,
			"2{Enter}",
		],
	])(
		"keeps focus in a %s after Enter",
		async (_kind, schema, label, key, committed, keys) => {
			const { user, rerenderWith } = setup(schema, FIRST);
			const field = screen.getByLabelText(label);

			await user.clear(field);
			await user.type(field, keys);
			rerenderWith(key, committed);

			expect(document.activeElement).toBe(field);
			expect(screen.getByLabelText(label)).toBe(field);
		},
	);

	it("shows the document's normalized value in the focused field", async () => {
		const { user, rerenderWith } = setup(layout({ type: "input", name: "str" }), FIRST);
		await openAdvanced(user);
		const field = screen.getByLabelText("Saved as");

		await user.clear(field);
		await user.type(field, " dex {Enter}");
		rerenderWith("name", "dex");

		expect(field).toHaveValue("dex");
		expect(field).toHaveFocus();
	});
});

describe("select size", () => {
	it("reads Not set when absent, unlike an input, which reads full", () => {
		const { unmount } = render(
			<Inspector
				schema={layout({ type: "select", name: "s", values: ["a"] })}
				selection={FIRST}
				onSetKey={vi.fn()}
				onEdit={vi.fn()}
			/>,
		);
		expect(screen.getByRole("button", { name: /Size/ })).toHaveTextContent("Not set");
		unmount();

		render(
			<Inspector
				schema={layout({ type: "input", name: "i" })}
				selection={FIRST}
				onSetKey={vi.fn()}
				onEdit={vi.fn()}
			/>,
		);
		expect(screen.getByRole("button", { name: /Size/ })).toHaveTextContent(
			"Full width",
		);
	});
});

describe("suggestions", () => {
	const LISTS = [{ key: "skills", label: "Skill names" }];

	function show(extra: object, systemLists?: typeof LISTS) {
		const onSetKey = vi.fn();
		render(
			<Inspector
				schema={layout({ type: "input", name: "skill", ...extra })}
				selection={FIRST}
				systemLists={systemLists}
				onSetKey={onSetKey}
				onEdit={vi.fn()}
			/>,
		);
		return { onSetKey, user: userEvent.setup() };
	}

	const setting = () => screen.queryByRole("button", { name: /Suggestions/ });

	it("shows a list by its label, and drops the key for None", async () => {
		const { onSetKey, user } = show({ autocomplete: "skills" }, LISTS);
		expect(setting()).toHaveTextContent("Skill names");

		await user.click(setting() as HTMLElement);
		await user.click(await screen.findByRole("option", { name: "None" }));
		expect(onSetKey).toHaveBeenLastCalledWith("autocomplete", undefined);
	});

	it("offers the system's lists where none is set", async () => {
		const { onSetKey, user } = show({}, LISTS);
		expect(setting()).toHaveTextContent("None");

		await user.click(setting() as HTMLElement);
		await user.click(await screen.findByRole("option", { name: "Skill names" }));
		expect(onSetKey).toHaveBeenLastCalledWith("autocomplete", "skills");
	});

	it.each([
		["the system has no lists", {}, []],
		["the field is a whole number", { value_type: "int" }, LISTS],
	])("is hidden when %s", (_label, extra, systemLists) => {
		show(extra, systemLists);

		expect(setting()).not.toBeInTheDocument();
	});

	it.each([
		["no list has it", LISTS, "feats (missing)"],
		["the lists haven't loaded", undefined, "feats"],
	])("shows a stored key when %s", (_label, systemLists, shown) => {
		show({ autocomplete: "feats" }, systemLists);

		expect(setting()?.querySelector(".react-aria-SelectValue")).toHaveTextContent(
			new RegExp(`^${shown.replace(/[()]/g, "\\$&")}$`),
		);
	});
});

describe("Advanced section", () => {
	const INPUT = layout({ type: "input", name: "str" });
	const advanced = () =>
		screen.getByText("Advanced").closest("details") as HTMLDetailsElement;

	it("holds the naming and live fields, collapsed by default, and leaves the rest in view", () => {
		setup(INPUT, FIRST);

		expect(advanced().open).toBe(false);
		for (const label of ["Saved as", "Editable during play"]) {
			expect(advanced()).toContainElement(screen.getByLabelText(label));
		}
		expect(advanced()).not.toContainElement(screen.getByLabelText("CSS classes"));
		expect(advanced()).not.toContainElement(screen.getByLabelText("Max length"));
		expect(advanced()).not.toContainElement(screen.getByLabelText("Default"));
	});

	it("keeps Saved as in view for a control outside a group, and under Advanced inside one", () => {
		const { unmount } = render(
			<Inspector
				schema={layout({
					type: "section",
					content: [{ type: "input", name: "str" }],
				})}
				selection={["elements", 0, "content", 0]}
				onSetKey={vi.fn()}
				onEdit={vi.fn()}
			/>,
		);
		expect(advanced()).not.toContainElement(screen.getByLabelText("Saved as"));
		unmount();

		render(
			<Inspector
				schema={layout({
					type: "group",
					content: [
						{ type: "label", text: "Strength" },
						{ type: "input", name: "str" },
					],
				})}
				selection={["elements", 0, "content", 1]}
				onSetKey={vi.fn()}
				onEdit={vi.fn()}
			/>,
		);
		expect(advanced()).toContainElement(screen.getByLabelText("Saved as"));
	});
});

describe("whole number fields", () => {
	const INT = layout({ type: "input", name: "hp", value_type: "int" });
	const SHORT = { type: "input", name: "hp", value_type: "int", maxlength: 2 };

	it.each([
		["outside a table", layout(SHORT), FIRST, "Extra small"],
		[
			"in a table row",
			layout({
				type: "template_grid",
				name: "g",
				template: [{ type: "group", content: [SHORT] }],
			}),
			["elements", 0, "template", 0, "content", 0],
			"Full width",
		],
		[
			"in a grid row",
			layout({
				type: "grid",
				name: "g",
				content: [{ type: "grid_row", key: "a", content: [SHORT] }],
			}),
			["elements", 0, "content", 0, "content", 0],
			"Full width",
		],
		[
			"in a repeater with columns",
			layout({ type: "repeater", name: "r", columns: ["1fr"], content: [SHORT] }),
			["elements", 0, "content", 0],
			"Full width",
		],
		[
			"in a table repeater",
			layout({ type: "repeater", name: "r", row_layout: "table", content: [SHORT] }),
			["elements", 0, "content", 0],
			"Full width",
		],
		[
			"in a repeater without columns",
			layout({ type: "repeater", name: "r", content: [SHORT] }),
			["elements", 0, "content", 0],
			"Extra small",
		],
		[
			"under a table row",
			layout({
				type: "repeater",
				name: "r",
				columns: ["1fr"],
				content: [{ type: "collapsible", name: "more", content: [SHORT] }],
			}),
			["elements", 0, "content", 0, "content", 0],
			"Extra small",
		],
	])("names the size an unsized one gets %s", (_where, schema, selection, label) => {
		setup(schema, selection as NodePath);

		expect(screen.getByRole("button", { name: /Size/ })).toHaveTextContent(label);
	});

	it("switches the type in one op, offering Allow negative only for whole numbers", async () => {
		const { edits, rerenderAll, user } = setup(
			layout({ type: "input", name: "hp", default: "5" }),
			FIRST,
		);
		expect(screen.queryByLabelText("Allow negative")).not.toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: /Type/ }));
		await user.click(await screen.findByRole("option", { name: "Whole number" }));

		expect(edits).toHaveLength(1);
		expect(edits[0]?.schema.elements[0]).toMatchObject({
			value_type: "int",
			default: 5,
		});

		rerenderAll(INT);
		await user.click(screen.getByLabelText("Allow negative"));
		expect(edits[1]?.schema.elements[0]).toMatchObject({ allow_negative: true });
	});

	it("writes the default as a number, refusing anything else", async () => {
		const { onSetKey, user } = setup(INT, FIRST);
		const box = screen.getByLabelText("Default");

		await user.type(box, "-1{Enter}");
		expect(screen.getByRole("alert")).toHaveTextContent("0 or higher");
		expect(onSetKey).not.toHaveBeenCalled();

		await user.clear(box);
		await user.type(box, "+12{Enter}");
		expect(onSetKey).toHaveBeenCalledWith("default", 12);
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("clears a rejected negative default once negatives are allowed", async () => {
		const { rerenderWith, user } = setup(INT, FIRST);
		await user.type(screen.getByLabelText("Default"), "-1{Enter}");

		rerenderWith("allow_negative", true);

		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		expect(screen.getByLabelText("Default")).toHaveValue("");
	});

	it("clears a rejected default when the type changes", async () => {
		const { rerenderAll, user } = setup(INT, FIRST);
		await user.type(screen.getByLabelText("Default"), "abc{Enter}");

		await user.click(screen.getByRole("button", { name: /Type/ }));
		await user.click(await screen.findByRole("option", { name: "Text" }));
		rerenderAll(layout({ type: "input", name: "hp" }));

		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		expect(screen.getByLabelText("Default")).toHaveValue("");
	});
});

describe("option labels", () => {
	it("lists the default first, unmarked, and drops the key when it is picked", async () => {
		const { onSetKey, user } = setup(
			layout({ type: "input", name: "str", size: "lg" }),
			FIRST,
		);

		await user.click(screen.getByRole("button", { name: /Size/ }));
		const options = await screen.findAllByRole("option");
		expect(options[0]).toHaveTextContent(/^Full width$/);
		expect(screen.queryByText(/Default \(/)).not.toBeInTheDocument();
		expect(screen.queryByText("Not set")).not.toBeInTheDocument();

		await user.click(options[0] as HTMLElement);
		expect(onSetKey).toHaveBeenCalledWith("size", undefined);
	});
});

describe("section sizing fields", () => {
	const section = layout({ type: "section", content: [] });

	it("commits a valid width, and says it only matters inside a Row", async () => {
		const { onSetKey, user } = setup(section, FIRST);
		expect(
			screen.getAllByText("Only used when this block sits inside a Row.")[0],
		).toBeInTheDocument();

		await user.type(screen.getByLabelText("Width"), "12rem");
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("width", "12rem");
	});

	it.each([
		["Width", "50%", "Width must be a non-negative px, rem, or em length"],
		["Grow", "-1", "Grow must be a non-negative number."],
	])(
		"rejects an invalid %s (%s) with a visible error",
		async (label, value, message) => {
			const { onSetKey, user } = setup(section, FIRST);

			await user.type(screen.getByLabelText(label), value);
			await user.tab();

			expect(screen.getByRole("alert")).toHaveTextContent(message);
			expect(onSetKey).not.toHaveBeenCalled();
		},
	);
});

describe("name", () => {
	const named = layout({
		type: "section",
		content: [
			{ type: "input", name: "str" },
			{ type: "input", name: "dex" },
		],
	});
	const DEX: NodePath = ["elements", 0, "content", 1];

	it("is refused when another field in scope has it", async () => {
		const { onSetKey, user } = setup(named, DEX);
		await openAdvanced(user);
		const field = screen.getByLabelText("Saved as");
		await user.clear(field);
		await user.type(field, "str");
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent('"str" is already used');
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("is accepted when free, including keeping its own name", async () => {
		const { onSetKey, user } = setup(named, DEX);
		await openAdvanced(user);
		const field = screen.getByLabelText("Saved as");

		await user.click(field);
		await user.tab();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();

		await user.clear(field);
		await user.type(field, "con");
		await user.tab();
		expect(onSetKey).toHaveBeenLastCalledWith("name", "con");
	});

	it("is refused when a formula couldn't name it", async () => {
		const { onSetKey, user } = setup(named, DEX);
		await openAdvanced(user);
		const field = screen.getByLabelText("Saved as");
		await user.clear(field);
		await user.type(field, "hit-points");
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent("Use only letters");
		expect(onSetKey).not.toHaveBeenCalled();
	});
});

describe("grid row key", () => {
	const grid = layout({
		type: "grid",
		name: "levels",
		content: [{ type: "grid_row", key: "ac", content: [] }],
	});
	const ROW: NodePath = ["elements", 0, "content", 0];

	it("is refused with a hyphen and accepted with a leading digit", async () => {
		const { onSetKey, user } = setup(grid, ROW);
		const field = screen.getByLabelText("Key");

		await user.clear(field);
		await user.type(field, "a-b");
		await user.tab();
		expect(screen.getByRole("alert")).toHaveTextContent("Use only letters");
		expect(onSetKey).not.toHaveBeenCalled();

		await user.clear(field);
		await user.type(field, "1");
		await user.tab();
		expect(onSetKey).toHaveBeenLastCalledWith("key", "1");
	});

	it("is refused when another row of the grid has it, but not its own", async () => {
		const rows = layout({
			type: "grid",
			name: "levels",
			content: [
				{ type: "grid_row", key: "ac", content: [] },
				{ type: "grid_row", key: "hp", content: [] },
			],
		});
		const { onSetKey, user } = setup(rows, ["elements", 0, "content", 1]);
		const field = screen.getByLabelText("Key");

		await user.click(field);
		await user.tab();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();

		await user.clear(field);
		await user.type(field, "ac");
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent(
			'"ac" is already used by another row.',
		);
		expect(onSetKey).not.toHaveBeenCalledWith("key", "ac");
	});
});

describe("other field kinds", () => {
	it("commits an enum choice immediately", async () => {
		const { onSetKey, user } = setup(layout({ type: "section", content: [] }), FIRST);

		await user.click(screen.getByRole("button", { name: /Direction/ }));
		await user.click(await screen.findByRole("option", { name: "Horizontal" }));

		expect(onSetKey).toHaveBeenCalledWith("orient_children", "horizontal");
	});

	it("commits a boolean immediately, as the default's opposite", async () => {
		const { onSetKey, user } = setup(HEADER, FIRST);

		await user.click(screen.getByLabelText("Header bar"));

		expect(onSetKey).toHaveBeenCalledWith("headerbar", false);
	});

	it("edits a list one option per line, dropping blank lines", async () => {
		const { onSetKey, user } = setup(
			layout({ type: "select", name: "class", values: ["Fighter", "Mage"] }),
			FIRST,
		);
		const field = screen.getByLabelText("Options (one per line)");
		expect(field).toHaveValue("Fighter\nMage");

		await user.clear(field);
		await user.type(field, "Rogue{Enter}{Enter}Cleric");
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("values", ["Rogue", "Cleric"]);
	});
});

describe("virtual fields", () => {
	afterEach(() => vi.useRealTimers());

	const fieldGroup = (extra: object = {}, ...more: object[]) =>
		layout({
			type: "section",
			content: [
				{
					type: "group",
					...extra,
					content: [
						{ type: "label", text: "Strength" },
						{ type: "input", name: "strength" },
						...more,
					],
				},
			],
		});
	const GROUP: NodePath = ["elements", 0, "content", 0];
	const groupOf = (result: OpResult) =>
		(result.schema.elements[0] as unknown as { content: Record<string, unknown>[] })
			.content[0] as { class?: string; content: { text?: string; name?: string }[] };

	it("edits a group's label through one op that also carries the name, never setKey", async () => {
		const { onSetKey, edits, user } = setup(fieldGroup(), GROUP);
		const label = screen.getByLabelText("Label");
		expect(label).toHaveValue("Strength");
		expect(label).toHaveAttribute("name", "builder_group_label_text");

		await user.clear(label);
		await user.type(label, "Brawn");
		await user.tab();

		expect(onSetKey).not.toHaveBeenCalled();
		expect(edits).toHaveLength(1);
		expect(groupOf(edits[0]).content).toEqual([
			{ type: "label", text: "Brawn" },
			{ type: "input", name: "brawn" },
		]);
	});

	it("renames the control from Saved as, refusing a name taken in scope or an empty one", async () => {
		const { edits, user } = setup(
			layout({
				type: "section",
				content: [
					{
						type: "group",
						content: [
							{ type: "label", text: "Strength" },
							{ type: "input", name: "str" },
						],
					},
					{ type: "input", name: "dex" },
				],
			}),
			GROUP,
		);
		await openAdvanced(user);
		const field = screen.getByLabelText("Saved as");
		expect(field).toHaveValue("str");

		await user.clear(field);
		await user.type(field, "dex");
		await user.tab();
		expect(screen.getByRole("alert")).toHaveTextContent('"dex" is already used');

		await user.clear(field);
		await user.tab();
		expect(screen.getByRole("alert")).toHaveTextContent("Saved as is required.");
		expect(edits).toHaveLength(0);

		await user.type(field, "str");
		await user.tab();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();

		await user.clear(field);
		await user.type(field, "brawn");
		await user.tab();
		expect(groupOf(edits.at(-1) as OpResult).content[1].name).toBe("brawn");
	});

	it("hides Saved as when the control is ambiguous, and Label when there is none", async () => {
		setup(
			layout({
				type: "group",
				content: [
					{ type: "input", name: "a" },
					{ type: "input", name: "b" },
				],
			}),
			FIRST,
		);

		expect(screen.queryByLabelText("Label")).not.toBeInTheDocument();
		expect(screen.queryByLabelText("Saved as")).not.toBeInTheDocument();
	});

	it("drops a rejected label for good once the stored one changes, as on undo", async () => {
		const committed = fieldGroup();
		const earlier = structuredClone(committed);
		Object.assign(groupOf({ schema: earlier } as OpResult).content[0], {
			text: "Str",
		});
		const { rerenderAll, user } = setup(committed, GROUP);
		const label = screen.getByLabelText("Label");
		await user.clear(label);
		await user.tab();
		expect(screen.getByRole("alert")).toHaveTextContent("Label is required.");

		rerenderAll(earlier);
		expect(label).toHaveValue("Str");
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();

		rerenderAll(committed);
		expect(label).toHaveValue("Strength");
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("reads Label position from the stacked token and writes it back keeping other tokens", async () => {
		const { edits, user } = setup(fieldGroup({ class: "big stacked wide" }), GROUP);
		const position = screen.getByRole("button", { name: /Label position/ });
		expect(position).toHaveTextContent("Above");

		await user.click(position);
		await user.click(await screen.findByRole("option", { name: "Beside" }));

		expect(groupOf(edits[0]).class).toBe("big wide");
	});

	const inRow = (cls?: string) =>
		layout({
			type: "section",
			orient_children: "horizontal",
			content: [
				{
					type: "group",
					class: cls,
					content: [
						{ type: "label", text: "Strength" },
						{ type: "input", name: "strength" },
					],
				},
			],
		});

	it.each([
		["a column", fieldGroup(), "Beside", "Above", "stacked"],
		["a row", inRow(), "Above", "Beside", "inline"],
		["a row, set to inline", inRow("inline"), "Beside", "Above", undefined],
	])(
		"shows the label position of a group in %s and writes the other",
		async (_where, schema, shown, chosen, written) => {
			const { edits, user } = setup(schema, GROUP);
			const position = screen.getByRole("button", { name: /Label position/ });
			expect(position).toHaveTextContent(shown);

			await user.click(position);
			await user.click(await screen.findByRole("option", { name: chosen }));

			expect(groupOf(edits[0]).class).toBe(written);
		},
	);

	const numberGroup = (cls?: string, extra: object = {}) =>
		layout({
			type: "group",
			class: cls,
			content: [
				{ type: "label", text: "Strength" },
				{ type: "input", name: "strength", value_type: "int" },
			],
			...extra,
		});

	it.each([
		["big", true, "big plain"],
		["big plain", false, "big"],
	])(
		"writes the number box setting of a group with class %j",
		async (cls, checked, written) => {
			const { edits, user } = setup(numberGroup(cls), FIRST);
			const box = screen.getByRole("checkbox", { name: "Box around the number" });
			expect(box).toHaveProperty("checked", checked);

			await user.click(box);

			expect((edits[0].schema.elements[0] as { class?: string }).class).toBe(written);
		},
	);

	it.each([
		["side by side", inRow(), GROUP],
		["with its label above", numberGroup("stacked"), FIRST],
		["boxed by its author", numberGroup("boxed"), FIRST],
		[
			"with a border of its own",
			numberGroup(undefined, { styles: { "border-width": "1px" } }),
			FIRST,
		],
		["holding text", fieldGroup(), GROUP],
	])("offers no number box for a group %s", (_which, schema, selection) => {
		setup(schema, selection);

		expect(
			screen.queryByRole("checkbox", { name: "Box around the number" }),
		).toBeNull();
	});

	it("offers content margins only while the header has its bar", () => {
		const { rerenderWith } = setup(HEADER, FIRST);
		expect(screen.getByLabelText("Add margins to the content below")).toBeChecked();

		rerenderWith("headerbar", false);

		expect(
			screen.queryByLabelText("Add margins to the content below"),
		).not.toBeInTheDocument();
	});

	it("says for a few seconds that only the ticked field is targeted", () => {
		vi.useFakeTimers();
		const { edits, rerenderAll } = setup(
			fieldGroup({}, { type: "input", name: "bonus" }),
			[...GROUP, "content", 2],
		);
		const notice = screen.getByRole("status");
		expect(notice).toBeEmptyDOMElement();

		fireEvent.click(screen.getByLabelText("Label targets this field"));
		rerenderAll(edits[0].schema);
		expect(notice).toHaveTextContent("Only this field will be targeted");

		act(() => vi.advanceTimersByTime(4000));
		expect(notice).toBeEmptyDOMElement();
	});

	it("has no targeting notice for a group's only field", () => {
		setup(fieldGroup(), [...GROUP, "content", 1]);

		expect(screen.queryByRole("status")).not.toBeInTheDocument();
	});

	it("offers no label targeting to a field outside a group", () => {
		setup(
			{
				schema_version: 1,
				elements: [{ type: "input", name: "bonus" }],
			} as SheetSchema,
			["elements", 0],
		);

		expect(screen.queryByLabelText("Label targets this field")).not.toBeInTheDocument();
	});

	describe("repeater remove button", () => {
		const REMOVE = { type: "button", label: "×", on_click: { row: "remove" } };
		const repeater = (...content: object[]) =>
			layout({ type: "repeater", name: "rows", content });
		const templateOf = (result: OpResult) =>
			(result.schema.elements[0] as unknown as { content: object[] }).content;
		const TOGGLE = "Show a remove button on each row";

		it("adds the button when switched on, not counting an add button or a loop", async () => {
			const others = [
				{ type: "input", name: "v" },
				{ type: "button", label: "Add", on_click: { row: "add" } },
				{ type: "loop", count: 2, content: [{ type: "text", text: "x" }] },
			];
			const { edits, onSetKey, user } = setup(repeater(...others), FIRST);
			const toggle = screen.getByLabelText(TOGGLE);
			expect(toggle).not.toBeChecked();

			await user.click(toggle);

			expect(onSetKey).not.toHaveBeenCalled();
			expect(templateOf(edits[0])).toEqual([...others, REMOVE]);
		});

		it("reads a hand-placed remove button as on and removes it when switched off", async () => {
			const { edits, user } = setup(
				repeater(
					{ type: "section", content: [{ type: "input", name: "v" }, REMOVE] },
					{ type: "button", label: "Add", on_click: { row: "add" } },
				),
				FIRST,
			);
			const toggle = screen.getByLabelText(TOGGLE);
			expect(toggle).toBeChecked();

			await user.click(toggle);

			expect(templateOf(edits[0])).toEqual([
				{ type: "section", content: [{ type: "input", name: "v" }] },
				{ type: "button", label: "Add", on_click: { row: "add" } },
			]);
		});
	});
});

describe("template grid items", () => {
	const ITEMS = [
		{ id: "aaaaaaaa", key: "str", label: "Strength" },
		{ id: "bbbbbbbb", key: "dex", label: "Dexterity" },
	];
	const grid = (items: unknown = ITEMS) =>
		layout({
			type: "template_grid",
			name: "stats",
			items,
			template: [{ type: "input", name: "v" }],
		});
	const row = (n: number, field: "label" | "key") =>
		screen.getByRole("textbox", { name: `Row ${n} ${field}` });

	it("lists one row per item in place of the Code-tab note", () => {
		setup(grid(), FIRST);

		expect(row(1, "label")).toHaveValue("Strength");
		expect(row(1, "key")).toHaveValue("str");
		expect(row(2, "label")).toHaveValue("Dexterity");
		expect(row(1, "label")).toHaveAttribute("name", "grid_item_label_0");
		expect(screen.queryByText(/Set in the Code tab/)).not.toBeInTheDocument();
	});

	it("adds a row whose label and key are unused", async () => {
		const { onSetKey, user } = setup(
			grid([
				{ key: "item_3", label: "A" },
				{ key: "b", label: "B" },
			]),
			FIRST,
		);

		await user.click(screen.getByRole("button", { name: "Add row" }));

		expect(onSetKey).toHaveBeenCalledWith("items", [
			{ key: "item_3", label: "A" },
			{ key: "b", label: "B" },
			{ key: "item_2", label: "Item 3" },
		]);
	});

	it("commits a label on blur and leaves the key and id alone", async () => {
		const { onSetKey, user } = setup(grid(), FIRST);

		await user.clear(row(1, "label"));
		await user.type(row(1, "label"), "Might");
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("items", [
			{ id: "aaaaaaaa", key: "str", label: "Might" },
			ITEMS[1],
		]);
	});

	it("doesn't commit a label that didn't change", async () => {
		const { onSetKey, user } = setup(grid(), FIRST);

		await user.click(row(1, "label"));
		await user.tab();

		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("rejects an empty label", async () => {
		const { onSetKey, user } = setup(grid(), FIRST);

		await user.clear(row(1, "label"));
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent("Label is required.");
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("commits a valid key edit", async () => {
		const { onSetKey, user } = setup(grid(), FIRST);

		await user.clear(row(2, "key"));
		await user.type(row(2, "key"), "agility{Enter}");

		expect(onSetKey).toHaveBeenCalledWith("items", [
			ITEMS[0],
			{ id: "bbbbbbbb", key: "agility", label: "Dexterity" },
		]);
	});

	it.each([
		["empty", "", "Key is required."],
		["hyphenated", "a-b", "Use only letters"],
		["a duplicate", "str", '"str" is already used'],
	])("rejects a key that is %s", async (_name, typed, message) => {
		const { onSetKey, user } = setup(grid(), FIRST);

		await user.clear(row(2, "key"));
		if (typed) await user.type(row(2, "key"), typed);
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent(message);
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("reorders and removes rows, keeping each item's id", async () => {
		const { onSetKey, user } = setup(grid(), FIRST);
		expect(screen.getByRole("button", { name: "Move row 1 up" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Move row 2 down" })).toBeDisabled();

		await user.click(screen.getByRole("button", { name: "Move row 1 down" }));
		expect(onSetKey).toHaveBeenLastCalledWith("items", [ITEMS[1], ITEMS[0]]);

		await user.click(screen.getByRole("button", { name: "Remove row 1" }));
		expect(onSetKey).toHaveBeenLastCalledWith("items", [ITEMS[1]]);
	});

	it("leaves items that aren't {key, label} strings to the Code tab", () => {
		setup(grid([{ key: "a", label: 1 }]), FIRST);

		expect(screen.getByText(/Set in the Code tab: items/)).toBeInTheDocument();
		expect(screen.queryByRole("group", { name: "Items" })).not.toBeInTheDocument();
	});
});

describe("table columns", () => {
	const table = (type: string, extra: object = {}) =>
		layout({ type, name: "t", content: [], ...extra });
	const columns = () => screen.queryByRole("group", { name: "Columns" });

	const FIELDS = [
		{ type: "input", name: "a" },
		{ type: "input", name: "b", value_type: "int", maxlength: 2 },
	];
	const AUTOMATIC = ["minmax(7rem, 1fr)", "minmax(2.5rem, min-content)"];

	it.each([
		[
			"grid",
			{ content: [{ type: "grid_row", key: "k", content: FIELDS }] },
			/Automatic:/,
		],
		["repeater", { content: FIELDS, row_layout: "table" }, /Automatic:/],
		["repeater", { content: FIELDS, row_layout: "row" }, /rows aren't a table/],
	])(
		"starts custom widths on a %s from its automatic tracks",
		async (type, extra, note) => {
			const { onSetKey, user } = setup(table(type, extra), FIRST);

			expect(columns()).toHaveTextContent(note);
			await user.click(screen.getByRole("button", { name: "Use custom widths" }));

			expect(onSetKey).toHaveBeenCalledWith("columns", AUTOMATIC);
		},
	);

	it.each([
		["repeater", { row_layout: "table" }, "Return to automatic"],
		["repeater", { row_layout: "row" }, "Remove custom widths"],
	])("removes a %s's columns with the button", async (type, extra, name) => {
		const { onSetKey, user } = setup(
			table(type, { columns: ["1fr", "2fr"], ...extra }),
			FIRST,
		);

		await user.click(screen.getByRole("button", { name }));

		expect(onSetKey).toHaveBeenCalledWith("columns", undefined);
	});

	it("starts a table with no cells from one flexible column", async () => {
		const { onSetKey, user } = setup(table("grid"), FIRST);

		await user.click(screen.getByRole("button", { name: "Use custom widths" }));

		expect(onSetKey).toHaveBeenCalledWith("columns", ["1fr"]);
	});

	it("removes the key when the last track is removed", async () => {
		const { onSetKey, user } = setup(table("grid", { columns: ["1fr"] }), FIRST);

		await user.click(screen.getByRole("button", { name: "Remove column 1" }));

		expect(onSetKey).toHaveBeenCalledWith("columns", undefined);
	});

	it("leaves a columns value that isn't a list of strings to the Code tab", () => {
		setup(table("grid", { columns: "1fr 2fr" }), FIRST);

		expect(screen.getByText(/Set in the Code tab: columns/)).toBeInTheDocument();
		expect(columns()).not.toBeInTheDocument();
	});
});

describe("header cell column", () => {
	const TABLE = layout({
		type: "template_grid",
		name: "t",
		items: [],
		template: [{ type: "text", text: "cell" }],
		header: [{ type: "text", text: "Score", col: 2 }],
	});

	it("is shown for a header cell, shows the current value, and rejects a bad one", async () => {
		const { onSetKey, user } = setup(TABLE, ["elements", 0, "header", 0]);
		const field = screen.getByLabelText("Column");
		expect(field).toHaveValue(2);
		expect(field).toHaveAttribute("name", "builder_text_col");

		await user.clear(field);
		await user.type(field, "0");
		await user.tab();
		expect(screen.getByRole("alert")).toHaveTextContent("whole number, 1 or higher");
		expect(onSetKey).not.toHaveBeenCalled();

		await user.clear(field);
		await user.type(field, "3");
		await user.tab();
		expect(onSetKey).toHaveBeenLastCalledWith("col", 3);
	});

	it("rejects text the browser can't read as a number instead of dropping the key", async () => {
		const { onSetKey, user } = setup(TABLE, ["elements", 0, "header", 0]);
		const field = screen.getByLabelText("Column");
		// A browser reads "1e" as "" and sets `badInput`, which jsdom never does.
		let badInput = true;
		Object.defineProperty(field, "validity", { get: () => ({ badInput }) });

		await user.clear(field);
		await user.tab();
		expect(screen.getByRole("alert")).toHaveTextContent("Column must be a number.");
		expect(onSetKey).not.toHaveBeenCalled();

		badInput = false;
		await user.type(field, "3");
		await user.tab();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		expect(onSetKey).toHaveBeenLastCalledWith("col", 3);
	});

	it("removes the key when cleared", async () => {
		const { onSetKey, user } = setup(TABLE, ["elements", 0, "header", 0]);

		await user.clear(screen.getByLabelText("Column"));
		await user.tab();

		expect(onSetKey).toHaveBeenCalledWith("col", undefined);
	});
});

describe("Code-tab-only keys", () => {
	it("are listed with a way to open the Code tab", async () => {
		const { onOpenCode, user } = setup(
			layout({
				type: "text",
				name: "mod",
				formula: { op: "add", args: [1, 2] },
				styles: { width: 5 },
			}),
			FIRST,
		);

		expect(screen.queryByLabelText("CSS styles")).not.toBeInTheDocument();
		expect(
			screen.getByText(/Set in the Code tab: styles, formula\./),
		).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Edit in the Code tab" }));

		expect(onOpenCode).toHaveBeenCalled();
	});
});

describe("CSS styles", () => {
	const styled = (styles?: unknown) =>
		layout({ type: "header", text: "Stats", styles });
	const box = () => screen.getByLabelText("CSS styles");

	it("commits the text as a styles object, and drops the key when emptied", async () => {
		const { onSetKey, rerenderWith, user } = setup(styled(), FIRST);

		await user.type(box(), "color:red; font-size: 2em{Enter}");
		expect(onSetKey).toHaveBeenLastCalledWith("styles", {
			color: "red",
			"font-size": "2em",
		});

		rerenderWith("styles", { color: "red" });
		expect(box()).toHaveValue("color: red");

		await user.clear(box());
		await user.tab();
		expect(onSetKey).toHaveBeenLastCalledWith("styles", undefined);
	});

	it("shows why text was rejected and writes nothing when the old styles are typed back", async () => {
		const { onSetKey, user } = setup(styled({ color: "red" }), FIRST);

		await user.type(box(), "; z-index: 2");
		await user.tab();
		expect(screen.getByRole("alert")).toHaveTextContent('"z-index" isn\'t allowed.');
		expect(box()).toHaveAttribute("aria-invalid", "true");

		await user.clear(box());
		await user.type(box(), "color:red");
		await user.tab();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		expect(onSetKey).not.toHaveBeenCalled();
	});

	it("shows a stored value's problem, and leaves it alone on blur", async () => {
		const { onSetKey, user } = setup(styled({ color: "red-ish" }), FIRST);

		expect(screen.getByRole("alert")).toHaveTextContent(
			'"red-ish" isn\'t a valid "color".',
		);
		await user.click(box());
		await user.tab();

		expect(onSetKey).not.toHaveBeenCalled();
		expect(screen.getByRole("alert")).toBeInTheDocument();
	});
});
