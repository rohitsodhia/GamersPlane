import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SheetSchema } from "../-components/types";
import { requiredBlock } from "./descriptors";
import { SheetBuilder } from "./SheetBuilder";
import { useBuilderHistory } from "./use-builder-history";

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

const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

const EXTERNAL = layout({ type: "section", content: [] });
const NAME_FIELD = { type: "input", name: "name" };
const NOTES_FIELD = { type: "textarea", name: "notes" };

// Stands in for the page: it owns the document, so a "Code tab edit" is a prop change.
function Harness({
	initial,
	onChange,
}: {
	initial: SheetSchema | Record<string, never>;
	onChange?: (next: SheetSchema) => void;
}) {
	const [schema, setSchema] = useState<SheetSchema | Record<string, never>>(initial);
	return (
		<>
			<button type="button" onClick={() => setSchema(EXTERNAL)}>
				external edit
			</button>
			<SheetBuilder
				schema={schema}
				onChange={(next) => {
					setSchema(next);
					onChange?.(next);
				}}
			/>
		</>
	);
}

const node = (container: HTMLElement, key: string) => {
	const el = container.querySelector(`[data-sheet-node="${key}"]`);
	if (!el) throw new Error(`no node ${key}`);
	return el;
};
const lastChange = (fn: ReturnType<typeof vi.fn>) =>
	fn.mock.lastCall?.[0] as SheetSchema;
const typesOf = (list: unknown) => (list as { type: string }[]).map((c) => c.type);

const toolbarAdd = () => screen.getByRole("button", { name: "+ Add element" });
const picker = () => screen.queryByRole("dialog", { name: "Add element" });
const pick = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
	const dialog = picker();
	if (!dialog) throw new Error("add popover is closed");
	await user.click(within(dialog).getByRole("button", { name }));
};
const pane = () => screen.queryByRole("complementary", { name: "Edit block" });
const inPane = () => {
	const el = pane();
	if (!el) throw new Error("edit pane is closed");
	return within(el);
};

describe("add popover", () => {
	it("adds to the end of the sheet when nothing is selected, then selects the block and closes", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(<Harness initial={{}} onChange={onChange} />);

		await user.click(toolbarAdd());
		expect(
			within(picker() as HTMLElement).getByText("Adds to the end of the sheet."),
		).toBeVisible();
		await pick(user, "Section");

		expect(lastChange(onChange)).toEqual(layout({ type: "section", content: [] }));
		expect(picker()).not.toBeInTheDocument();
		expect(inPane().getByRole("heading", { name: "Section" })).toBeInTheDocument();
	});

	it.each([
		["Row", { type: "section", orient_children: "horizontal", content: [] }],
		["Column", { type: "section", width: "15rem", grow: 1, content: [] }],
	])("adds a %s as a section with the matching keys, labelled by them", async (name, expected) => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(<Harness initial={{}} onChange={onChange} />);

		await user.click(toolbarAdd());
		await pick(user, name);

		expect(lastChange(onChange)).toEqual(layout(expected));
		expect(inPane().getByRole("heading", { name })).toBeInTheDocument();
	});

	it("only offers sections at the top of the sheet, and says so", async () => {
		const user = userEvent.setup();
		render(<Harness initial={layout({ type: "section", content: [] })} />);

		await user.click(toolbarAdd());
		const dialog = within(picker() as HTMLElement);

		expect(dialog.getByText(/top of the sheet takes only/)).toBeVisible();
		expect(dialog.getByText(/side by side/)).toBeVisible();
		for (const name of ["Section", "Row", "Column", "Collapsible"]) {
			expect(dialog.getByRole("button", { name })).toBeEnabled();
		}
		expect(
			dialog.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
		).toEqual(["Layout"]);
	});

	it("lists the groups in order, with no Advanced group", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness initial={layout({ type: "section", content: [] })} />,
		);

		await user.click(node(container, "elements.0"));
		await user.click(toolbarAdd());
		const dialog = within(picker() as HTMLElement);

		expect(
			dialog.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
		).toEqual(["Layout", "Fields", "Text", "Tables and lists"]);
	});

	it("adds a Dropdown as a bare select", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout({ type: "section", content: [] })}
				onChange={onChange}
			/>,
		);

		await user.click(node(container, "elements.0"));
		await user.click(toolbarAdd());
		await pick(user, "Dropdown");

		expect(lastChange(onChange).elements[0]).toMatchObject({
			content: [{ type: "select", name: "select" }],
		});
		expect(inPane().getByRole("heading", { name: /^Dropdown/ })).toBeInTheDocument();
	});

	it("offers a label-only group just fields, and Text only once it has a field", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness
				initial={layout({
					type: "section",
					content: [
						{ type: "group", content: [{ type: "label", text: "Label" }] },
						{
							type: "group",
							content: [
								{ type: "label", text: "Dex" },
								{ type: "input", name: "dex" },
							],
						},
					],
				})}
			/>,
		);

		await user.click(node(container, "elements.0.content.0"));
		await user.click(toolbarAdd());
		let dialog = within(picker() as HTMLElement);
		expect(
			dialog.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
		).toEqual(["Fields"]);
		expect(dialog.queryByRole("button", { name: "Label" })).toBeNull();
		expect(dialog.queryByRole("button", { name: "Text" })).toBeNull();

		await user.keyboard("{Escape}");
		await user.click(node(container, "elements.0.content.1"));
		await user.click(toolbarAdd());
		dialog = within(picker() as HTMLElement);
		expect(
			dialog.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
		).toEqual(["Fields", "Text"]);
		expect(dialog.getByRole("button", { name: "Text" })).toBeTruthy();
		expect(dialog.queryByRole("button", { name: "Label" })).toBeNull();
	});

	it("offers + Add field in a label-only group, and a field added there is one undo step named for the label", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(
			<Harness
				initial={layout({
					type: "section",
					content: [
						{ type: "group", content: [{ type: "label", text: "Strength" }] },
						{
							type: "group",
							content: [
								{ type: "label", text: "Dex" },
								{ type: "input", name: "dex" },
							],
						},
					],
				})}
				onChange={onChange}
			/>,
		);

		expect(screen.getAllByRole("button", { name: "+ Add field" })).toHaveLength(1);
		await user.click(screen.getByRole("button", { name: "+ Add field" }));
		await pick(user, "Checkbox");

		const group = (
			lastChange(onChange).elements[0] as unknown as {
				content: { content: unknown[] }[];
			}
		).content[0];
		expect(group?.content).toEqual([
			{ type: "label", text: "Strength" },
			{ type: "checkbox", name: "strength" },
		]);
		expect(
			screen.queryByRole("button", { name: "+ Add field" }),
		).not.toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Undo" }));
		expect(
			(
				lastChange(onChange).elements[0] as unknown as {
					content: { content: unknown[] }[];
				}
			).content[0]?.content,
		).toEqual([{ type: "label", text: "Strength" }]);
	});

	it("adds inside a selected container", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout({ type: "section", content: [] })}
				onChange={onChange}
			/>,
		);

		await user.click(node(container, "elements.0"));
		await user.click(toolbarAdd());
		await pick(user, "Header");

		expect(lastChange(onChange).elements[0]).toMatchObject({
			content: [{ type: "header" }],
		});
	});

	it("adds after a selected leaf", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout({
					type: "section",
					content: [
						{ type: "input", name: "str" },
						{ type: "label", text: "tail" },
					],
				})}
				onChange={onChange}
			/>,
		);

		await user.click(node(container, "elements.0.content.0"));
		await user.click(toolbarAdd());
		await pick(user, "Header");

		const section = lastChange(onChange).elements[0] as unknown as { content: unknown };
		expect(typesOf(section.content)).toEqual(["input", "header", "label"]);
	});

	it("leaves out a type the target slot doesn't accept", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness
				initial={layout({
					type: "repeater",
					name: "items",
					content: [{ type: "input", name: "field" }],
				})}
			/>,
		);
		const header = () =>
			within(picker() as HTMLElement).queryByRole("button", { name: "Header" });

		await user.click(toolbarAdd());
		expect(header()).not.toBeInTheDocument();

		await user.click(node(container, "elements.0"));
		await user.click(toolbarAdd());
		expect(header()).toBeEnabled();
	});

	it("opens on the first press, closes on the second, and closes on Esc", async () => {
		const user = userEvent.setup();
		render(<Harness initial={{}} />);

		await user.click(toolbarAdd());
		expect(picker()).toBeInTheDocument();
		await user.click(toolbarAdd());
		expect(picker()).not.toBeInTheDocument();

		await user.click(toolbarAdd());
		await user.keyboard("{Escape}");
		expect(picker()).not.toBeInTheDocument();
	});

	it("adds into an empty container from its placeholder, and toggles there too", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(
			<Harness
				initial={layout({
					type: "section",
					content: [{ type: "section", orient_children: "horizontal", content: [] }],
				})}
				onChange={onChange}
			/>,
		);
		const placeholder = () =>
			screen.getByRole("button", { name: "+ Add to empty row" });

		await user.click(placeholder());
		expect(within(picker() as HTMLElement).getByText("Adds inside Row.")).toBeVisible();
		await user.click(placeholder());
		expect(picker()).not.toBeInTheDocument();

		await user.click(placeholder());
		await pick(user, "Header");

		const section = lastChange(onChange).elements[0] as unknown as {
			content: { content: unknown }[];
		};
		expect(typesOf(section.content[0]?.content)).toEqual(["header"]);
		expect(picker()).not.toBeInTheDocument();
	});

	it("offers before, after, and inside next to the selected block, inside only for containers", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout({ type: "section", content: [{ type: "input", name: "str" }] })}
				onChange={onChange}
			/>,
		);

		await user.click(node(container, "elements.0.content.0"));
		const handles = () =>
			within(screen.getByRole("toolbar", { name: "Add around selected block" }));
		expect(
			handles().queryByRole("button", { name: "Add inside" }),
		).not.toBeInTheDocument();
		await user.click(handles().getByRole("button", { name: "Add before" }));
		await pick(user, "Header");

		const section = lastChange(onChange).elements[0] as unknown as { content: unknown };
		expect(typesOf(section.content)).toEqual(["header", "input"]);

		await user.click(node(container, "elements.0"));
		expect(handles().getByRole("button", { name: "Add inside" })).toBeInTheDocument();
	});

	it("reads left and right for a child of a Row, and inserts to the right at index + 1", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout({
					type: "section",
					orient_children: "horizontal",
					content: [
						{ type: "input", name: "str" },
						{ type: "input", name: "dex" },
					],
				})}
				onChange={onChange}
			/>,
		);

		await user.click(node(container, "elements.0.content.0"));
		const handles = within(
			screen.getByRole("toolbar", { name: "Add around selected block" }),
		);
		expect(
			handles.getByRole("button", { name: "Add to the left" }),
		).toBeInTheDocument();
		expect(
			handles.queryByRole("button", { name: "Add before" }),
		).not.toBeInTheDocument();
		expect(
			handles.queryByRole("button", { name: "Add after" }),
		).not.toBeInTheDocument();

		await user.click(handles.getByRole("button", { name: "Add to the right" }));
		expect(
			within(picker() as HTMLElement).getByText('Adds right of Text field "str".'),
		).toBeVisible();
		await pick(user, "Header");

		const section = lastChange(onChange).elements[0] as unknown as { content: unknown };
		expect(typesOf(section.content)).toEqual(["input", "header", "input"]);
	});
});

describe("edit pane", () => {
	const SECTION = layout({
		type: "section",
		content: [
			{ type: "label", text: "a" },
			{ type: "label", text: "b" },
		],
	});

	describe("lists area", () => {
		const TABLE = {
			type: "template_grid",
			name: "t",
			items: [{ key: "a", label: "A" }],
			template: [{ type: "input", name: "v" }],
		};
		const TWO_TABLES_AND_SECTION = layout(
			TABLE,
			{ ...TABLE, name: "u" },
			{ type: "section", content: [{ type: "label", text: "a" }] },
		);
		const stubNarrow = () =>
			vi.stubGlobal("matchMedia", () => ({
				matches: true,
				addEventListener() {},
				removeEventListener() {},
			}));
		const tab = (name: string) => screen.queryByRole("tab", { name });

		it("holds Items and Columns for a Templated Table, and is absent for a Section", async () => {
			const user = userEvent.setup();
			const { container } = render(<Harness initial={TWO_TABLES_AND_SECTION} />);

			await user.click(node(container, "elements.0"));
			expect(pane()).toHaveAttribute("data-has-lists");
			expect(inPane().getByRole("group", { name: "Items" })).toBeInTheDocument();
			expect(inPane().getByRole("group", { name: "Columns" })).toBeInTheDocument();

			await user.click(node(container, "elements.2"));
			expect(pane()).not.toHaveAttribute("data-has-lists");
			expect(inPane().queryByRole("group", { name: "Items" })).not.toBeInTheDocument();
		});

		it("splits into Block, Settings, and Lists tabs on a narrow screen, with Lists only when it has content", async () => {
			stubNarrow();
			const user = userEvent.setup();
			const { container } = render(<Harness initial={TWO_TABLES_AND_SECTION} />);

			await user.click(node(container, "elements.0"));
			expect(tab("Block")).toBeInTheDocument();
			expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
			expect(tab("Lists")).toBeInTheDocument();

			await user.click(node(container, "elements.2"));
			expect(tab("Settings")).toBeInTheDocument();
			expect(tab("Lists")).not.toBeInTheDocument();
		});

		it("keeps the active tab across selections while it still exists, else falls back to Settings", async () => {
			stubNarrow();
			const user = userEvent.setup();
			const { container } = render(<Harness initial={TWO_TABLES_AND_SECTION} />);

			await user.click(node(container, "elements.0"));
			await user.click(tab("Lists") as HTMLElement);
			expect(inPane().getByRole("group", { name: "Items" })).toBeInTheDocument();

			await user.click(node(container, "elements.1"));
			expect(tab("Lists")).toHaveAttribute("aria-selected", "true");

			await user.click(node(container, "elements.2"));
			expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
		});
	});

	it("names a repeater by its plain-language label in the heading and path", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness
				initial={layout({
					type: "section",
					content: [{ type: "repeater", name: "r", content: [] }],
				})}
			/>,
		);

		await user.click(node(container, "elements.0.content.0"));

		expect(
			inPane().getByRole("heading", { name: 'Repeating rows "r"' }),
		).toBeInTheDocument();
		expect(
			inPane().getByRole("navigation", { name: "Selected element" }),
		).toHaveTextContent('Section›Repeating rows "r"');
	});

	it("opens on selection, swaps content for another block, and shows the path", async () => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={SECTION} />);
		expect(pane()).not.toBeInTheDocument();

		await user.click(node(container, "elements.0.content.1"));
		expect(inPane().getByRole("heading", { name: "Label" })).toBeInTheDocument();
		expect(
			inPane().getByRole("navigation", { name: "Selected element" }),
		).toHaveTextContent("Section›Label");

		await user.click(node(container, "elements.0"));
		expect(inPane().getByRole("heading", { name: "Section" })).toBeInTheDocument();
	});

	it("selects an ancestor from its breadcrumb", async () => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={SECTION} />);

		await user.click(node(container, "elements.0.content.0"));
		await user.click(inPane().getByRole("button", { name: "Section" }));

		expect(inPane().getByRole("heading", { name: "Section" })).toBeInTheDocument();
	});

	it.each([
		[
			"the close button",
			async (user: ReturnType<typeof userEvent.setup>) =>
				user.click(inPane().getByRole("button", { name: "Close" })),
		],
		[
			"Esc",
			async (user: ReturnType<typeof userEvent.setup>) => user.keyboard("{Escape}"),
		],
		[
			"a click on blank canvas",
			async (user: ReturnType<typeof userEvent.setup>) =>
				user.click(screen.getByRole("region", { name: "Sheet canvas" })),
		],
	])("closes on %s", async (_name, close) => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={SECTION} />);
		await user.click(node(container, "elements.0"));
		expect(pane()).toBeInTheDocument();

		await close(user);

		expect(pane()).not.toBeInTheDocument();
	});

	it("edits a field in place", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout({ type: "header", text: "Stats" })}
				onChange={onChange}
			/>,
		);

		await user.click(node(container, "elements.0"));
		const field = inPane().getByLabelText("Text");
		await user.clear(field);
		await user.type(field, "Skills{Enter}");

		expect(lastChange(onChange).elements[0]).toMatchObject({ text: "Skills" });
	});

	it("moves, duplicates, selects the parent of, and deletes the block", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(<Harness initial={SECTION} onChange={onChange} />);
		const texts = () =>
			(
				lastChange(onChange).elements[0] as unknown as { content: { text: string }[] }
			).content.map((c) => c.text);

		await user.click(node(container, "elements.0.content.0"));
		expect(inPane().getByRole("button", { name: "Move up" })).toBeDisabled();
		await user.click(inPane().getByRole("button", { name: "Move down" }));
		expect(texts()).toEqual(["b", "a"]);

		await user.click(inPane().getByRole("button", { name: "Duplicate" }));
		expect(texts()).toEqual(["b", "a", "a"]);

		await user.click(inPane().getByRole("button", { name: "Delete" }));
		expect(texts()).toEqual(["b", "a"]);

		await user.click(node(container, "elements.0.content.0"));
		await user.click(inPane().getByRole("button", { name: "Select parent" }));
		expect(inPane().getByRole("heading", { name: "Section" })).toBeInTheDocument();
		expect(inPane().getByRole("button", { name: "Select parent" })).toBeDisabled();
	});

	it("inserts after the block, and adds inside a container with no placeholder", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(<Harness initial={SECTION} onChange={onChange} />);
		const types = () =>
			typesOf(
				(lastChange(onChange).elements[0] as unknown as { content: unknown }).content,
			);

		await user.click(node(container, "elements.0.content.0"));
		await user.click(inPane().getByRole("button", { name: "Insert after" }));
		await pick(user, "Text field");
		expect(types()).toEqual(["label", "input", "label"]);

		await user.click(node(container, "elements.0"));
		await user.click(inPane().getByRole("button", { name: "Add inside" }));
		await pick(user, "Header");
		expect(types()).toEqual(["label", "input", "label", "header"]);
	});

	describe("adding to a slot past the main one", () => {
		const TABLE = layout({
			type: "template_grid",
			name: "t",
			items: [{ key: "a", label: "A" }],
			template: [{ type: "input", name: "v" }],
		});
		const REPEATER = layout({
			type: "repeater",
			name: "r",
			content: [{ type: "input", name: "f" }],
		});

		it("adds a header cell to a Table and never offers a label there", async () => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			const { container } = render(<Harness initial={TABLE} onChange={onChange} />);

			await user.click(node(container, "elements.0"));
			await user.click(inPane().getByRole("button", { name: "Add header cell" }));
			expect(
				within(picker() as HTMLElement).queryByRole("button", { name: "Label" }),
			).not.toBeInTheDocument();
			await pick(user, "Text");

			const table = lastChange(onChange).elements[0] as unknown as {
				header: { type: string }[];
				template: unknown[];
			};
			expect(typesOf(table.header)).toEqual(["text"]);
			expect(table.template).toHaveLength(1);
			expect(inPane().getByLabelText("Column")).toBeInTheDocument();
		});

		it("adds a header cell to Repeating rows", async () => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			const { container } = render(<Harness initial={REPEATER} onChange={onChange} />);

			await user.click(node(container, "elements.0"));
			await user.click(inPane().getByRole("button", { name: "Add header cell" }));
			await pick(user, "Text");

			const repeater = lastChange(onChange).elements[0] as unknown as {
				header: { type: string }[];
			};
			expect(typesOf(repeater.header)).toEqual(["text"]);
		});

		it.each([
			["a Table", { type: "grid", name: "g", content: [] }],
			["a Section", { type: "section", content: [{ type: "text", text: "x" }] }],
		])("has no extra slot button on %s", async (_name, block) => {
			const user = userEvent.setup();
			const { container } = render(<Harness initial={layout(block)} />);

			await user.click(node(container, "elements.0"));

			expect(inPane().queryByRole("button", { name: /^Add .* cell$/ })).toBeNull();
		});
	});

	describe("rows of a Table", () => {
		const ROW = {
			type: "grid_row",
			key: "row_1",
			content: [
				{ type: "text", text: "Row 1" },
				{ type: "input", name: "fort" },
			],
		};
		const grid = (...content: unknown[]) =>
			layout({ type: "grid", name: "saves", content });

		it("adds a row inside the grid that copies the last one under a fresh key", async () => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			const { container } = render(<Harness initial={grid(ROW)} onChange={onChange} />);

			await user.click(node(container, "elements.0"));
			await user.click(inPane().getByRole("button", { name: "Add row" }));
			await pick(user, "Table row");

			const rows = (
				lastChange(onChange).elements[0] as unknown as { content: unknown[] }
			).content;
			expect(rows).toEqual([
				ROW,
				{
					type: "grid_row",
					key: "row_2",
					content: [
						{ type: "text", text: "Row 2" },
						{ type: "input", name: "fort" },
					],
				},
			]);
		});

		it("offers a header only while the grid has none, and puts it first", async () => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			const { container } = render(<Harness initial={grid(ROW)} onChange={onChange} />);

			await user.click(node(container, "elements.0"));
			await user.click(inPane().getByRole("button", { name: "Add row" }));
			await pick(user, "Header row");
			expect(
				typesOf(
					(lastChange(onChange).elements[0] as unknown as { content: unknown }).content,
				),
			).toEqual(["grid_header", "grid_row"]);

			await user.click(node(container, "elements.0"));
			await user.click(inPane().getByRole("button", { name: "Add row" }));
			expect(
				within(picker() as HTMLElement).queryByRole("button", { name: "Header row" }),
			).not.toBeInTheDocument();
			expect(
				within(picker() as HTMLElement).getByRole("button", { name: "Table row" }),
			).toBeInTheDocument();
		});

		it("lets an empty row be selected from its placeholder and filled", async () => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			const { container } = render(
				<Harness
					initial={grid({ type: "grid_row", key: "row_1", content: [] })}
					onChange={onChange}
				/>,
			);

			await user.click(screen.getByRole("button", { name: "+ Add to empty row" }));
			await pick(user, "Text field");

			expect(
				typesOf(
					(
						lastChange(onChange).elements[0] as unknown as {
							content: { content: unknown }[];
						}
					).content[0].content,
				),
			).toEqual(["input"]);
			expect(node(container, "elements.0.content.0")).toBeInTheDocument();
		});
	});
});

describe("history and shortcuts", () => {
	it("undoes and redoes through the toolbar", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(<Harness initial={{}} onChange={onChange} />);
		await user.click(toolbarAdd());
		await pick(user, "Section");

		await user.click(screen.getByRole("button", { name: "Undo" }));
		expect(lastChange(onChange)).toEqual({});
		expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();

		await user.click(screen.getByRole("button", { name: "Redo" }));
		expect(lastChange(onChange)).toEqual(layout({ type: "section", content: [] }));
	});

	it("reverts a label edit and the name that followed it in one undo", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const GROUP = layout({
			type: "section",
			content: [
				{
					type: "group",
					content: [
						{ type: "label", text: "Label" },
						{ type: "input", name: "field" },
					],
				},
			],
		});
		const { container } = render(<Harness initial={GROUP} onChange={onChange} />);

		await user.click(node(container, "elements.0.content.0.content.0"));
		const text = inPane().getByLabelText("Text");
		await user.clear(text);
		await user.type(text, "Strength{Enter}");
		const group = () =>
			(lastChange(onChange).elements[0] as unknown as { content: unknown[] })
				.content[0];
		expect(group()).toEqual({
			type: "group",
			content: [
				{ type: "label", text: "Strength" },
				{ type: "input", name: "strength" },
			],
		});

		await user.click(screen.getByRole("button", { name: "Undo" }));

		expect(lastChange(onChange)).toEqual(GROUP);
	});

	const TWO = layout({ type: "label", text: "a" }, { type: "label", text: "b" });
	const texts = (onChange: ReturnType<typeof vi.fn>) =>
		(lastChange(onChange).elements as unknown as { text: string }[]).map((c) => c.text);

	it.each([
		["{Delete}", ["b"]],
		["{Control>}d{/Control}", ["a", "a", "b"]],
		["{Alt>}{ArrowDown}{/Alt}", ["b", "a"]],
	])("%s edits the selected block", async (keys, expected) => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(<Harness initial={TWO} onChange={onChange} />);
		await user.click(node(container, "elements.0"));

		await user.keyboard(keys);

		expect(texts(onChange)).toEqual(expected);
	});

	it("undoes with Ctrl+Z and redoes with Cmd+Shift+Z", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(<Harness initial={TWO} onChange={onChange} />);
		await user.click(node(container, "elements.0"));
		await user.keyboard("{Delete}");

		await user.keyboard("{Control>}z{/Control}");
		expect(texts(onChange)).toEqual(["a", "b"]);
		await user.keyboard("{Meta>}{Shift>}z{/Shift}{/Meta}");
		expect(texts(onChange)).toEqual(["b"]);
	});

	it("leaves keys alone while typing in a pane field", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout({ type: "header", text: "Stats" })}
				onChange={onChange}
			/>,
		);
		await user.click(node(container, "elements.0"));

		await user.click(inPane().getByLabelText("Text"));
		await user.keyboard("ab{Backspace}{Escape}{Control>}d{/Control}");

		expect(onChange).not.toHaveBeenCalled();
		expect(pane()).toBeInTheDocument();
	});
});

describe("selection", () => {
	it("clears a selection an outside edit invalidated, closing the pane and the history", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness
				initial={layout({
					type: "section",
					content: [
						{ type: "label", text: "a" },
						{ type: "label", text: "b" },
					],
				})}
			/>,
		);
		await user.click(node(container, "elements.0.content.1"));
		await user.click(toolbarAdd());
		await pick(user, "Header");
		expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();

		await user.click(screen.getByRole("button", { name: "external edit" }));

		expect(pane()).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
	});
});

describe("template grid item label click", () => {
	it("selects the grid and focuses that item's label field in the pane", async () => {
		const user = userEvent.setup();
		render(
			<Harness
				initial={layout({
					type: "template_grid",
					name: "stats",
					items: [
						{ key: "str", label: "Strength" },
						{ key: "dex", label: "Dexterity" },
					],
					template: [{ type: "input", name: "v" }],
				})}
			/>,
		);

		await user.click(screen.getByText("Dexterity"));

		expect(inPane().getByRole("textbox", { name: "Row 2 label" })).toHaveFocus();
	});
});

describe("delete notice", () => {
	it("announces a delete, restores the block on Undo, and clears on dismiss", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout({ type: "input", name: "str" }, { type: "label", text: "b" })}
				onChange={onChange}
			/>,
		);
		await user.click(node(container, "elements.0"));
		await user.keyboard("{Delete}");

		expect(screen.getByRole("status")).toHaveTextContent('Deleted Text field "str".');
		expect(lastChange(onChange).elements).toHaveLength(1);

		await user.click(
			within(screen.getByRole("status")).getByRole("button", { name: "Undo" }),
		);
		expect(lastChange(onChange).elements).toHaveLength(2);
		expect(screen.queryByRole("status")).not.toBeInTheDocument();

		await user.click(node(container, "elements.0"));
		await user.click(inPane().getByRole("button", { name: "Delete" }));
		await user.click(screen.getByRole("button", { name: "Dismiss" }));
		expect(screen.queryByRole("status")).not.toBeInTheDocument();
	});

	it("goes away on the next selection", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness
				initial={layout({ type: "label", text: "a" }, { type: "label", text: "b" })}
			/>,
		);
		await user.click(node(container, "elements.0"));
		await user.keyboard("{Delete}");
		expect(screen.getByRole("status")).toBeInTheDocument();

		await user.click(node(container, "elements.0"));

		expect(screen.queryByRole("status")).not.toBeInTheDocument();
	});
});

describe("history across remounts", () => {
	function RemountHarness() {
		const [schema, setSchema] = useState<SheetSchema>(
			layout({ type: "label", text: "a" }, { type: "label", text: "b" }),
		);
		const [shown, setShown] = useState(true);
		const history = useBuilderHistory(schema, setSchema);
		return (
			<>
				<button type="button" onClick={() => setShown((s) => !s)}>
					toggle
				</button>
				{shown ? (
					<SheetBuilder schema={schema} onChange={setSchema} history={history} />
				) : null}
				<span data-testid="count">{(schema.elements as unknown[]).length}</span>
			</>
		);
	}

	it("keeps the undo stack when the builder is unmounted and mounted again", async () => {
		const user = userEvent.setup();
		const { container } = render(<RemountHarness />);
		await user.click(node(container, "elements.0"));
		await user.keyboard("{Delete}");
		expect(screen.getByTestId("count")).toHaveTextContent("1");

		await user.click(screen.getByRole("button", { name: "toggle" }));
		await user.click(screen.getByRole("button", { name: "toggle" }));
		await user.click(screen.getByRole("button", { name: "Undo" }));

		expect(screen.getByTestId("count")).toHaveTextContent("2");
	});
});

describe("required fields", () => {
	const GROUP_PATH = "elements.0.content.0";
	const REQUIRED = layout(requiredBlock("name"), requiredBlock("notes"));
	const field = (name: string) => screen.getByRole("button", { name });
	// The rich-text editor's own toolbar has an Undo button too.
	const toolbarUndo = () => screen.getByText("Undo", { selector: "button" });

	it("marks a required group, explains it, and disables Delete with the reason", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(<Harness initial={REQUIRED} onChange={onChange} />);

		await user.click(node(container, GROUP_PATH));

		expect(inPane().getByText("Required")).toBeInTheDocument();
		expect(inPane().getByRole("button", { name: "Delete" })).toBeDisabled();
		expect(inPane().getByText("Every sheet needs a Name field.")).toBeInTheDocument();

		await user.keyboard("{Delete}");

		expect(screen.getByRole("alert")).toHaveTextContent(
			"Every sheet needs a Name field.",
		);
		expect(onChange).not.toHaveBeenCalled();
	});

	it("blocks deleting a container that holds a required field", async () => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={REQUIRED} />);

		await user.click(node(container, "elements.0"));

		expect(inPane().getByRole("button", { name: "Delete" })).toBeDisabled();
		expect(inPane().queryByText("Required")).not.toBeInTheDocument();
	});

	it("leaves Delete on for a field that isn't required", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness
				initial={layout({
					type: "section",
					content: [{ type: "input", name: "str" }, NAME_FIELD, NOTES_FIELD],
				})}
			/>,
		);

		await user.click(node(container, "elements.0.content.0"));

		expect(inPane().getByRole("button", { name: "Delete" })).toBeEnabled();
		expect(inPane().queryByText("Required")).not.toBeInTheDocument();
	});

	it("shows Saved as read-only on the required control and, through its group, on the group", async () => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={REQUIRED} />);

		await user.click(node(container, `${GROUP_PATH}.content.1`));
		expect(inPane().getByText("Required")).toBeInTheDocument();
		expect(inPane().getByLabelText("Saved as")).toHaveAttribute("readonly");
		expect(inPane().getByLabelText("Saved as")).toHaveValue("name");

		await user.click(node(container, GROUP_PATH));
		expect(inPane().getByLabelText("Saved as")).toHaveAttribute("readonly");
		expect(inPane().getByLabelText("Saved as")).toHaveValue("name");
	});

	it("lets an extra duplicate go, since one match remains", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout(NAME_FIELD, NAME_FIELD, NOTES_FIELD)}
				onChange={onChange}
			/>,
		);

		await user.click(node(container, "elements.1"));
		expect(inPane().getByRole("button", { name: "Delete" })).toBeEnabled();
		await user.keyboard("{Delete}");

		expect(typesOf(lastChange(onChange).elements)).toEqual(["input", "textarea"]);
	});

	describe("on an empty sheet", () => {
		it("offers both fields and adds them as one undoable step", async () => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			render(<Harness initial={{}} onChange={onChange} />);

			expect(screen.getByRole("note")).toHaveTextContent(
				"until it has a Name field and a Notes field.",
			);

			await user.click(field("Add them"));

			expect(lastChange(onChange)).toEqual(REQUIRED);
			expect(onChange).toHaveBeenCalledTimes(1);
			expect(inPane().getByRole("heading", { name: "Section" })).toBeInTheDocument();
			expect(screen.queryByRole("note")).not.toBeInTheDocument();

			await user.click(toolbarUndo());
			expect(lastChange(onChange)).toEqual({});
			expect(toolbarUndo()).toBeDisabled();
			expect(field("Add them")).toBeInTheDocument();
		});
	});

	describe("on a sheet missing required fields", () => {
		it("names only what is missing and appends one section with just that", async () => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			render(
				<Harness
					initial={layout({ type: "section", content: [NAME_FIELD] })}
					onChange={onChange}
				/>,
			);

			expect(screen.getByRole("note")).toHaveTextContent(
				"This sheet can't be published until it has a Notes field.",
			);

			await user.click(field("Add them"));

			const elements = lastChange(onChange).elements as unknown as { type: string }[];
			expect(elements).toHaveLength(2);
			expect(elements[1]).toEqual(requiredBlock("notes"));
			expect(screen.queryByRole("note")).not.toBeInTheDocument();

			await user.click(toolbarUndo());
			expect(lastChange(onChange).elements).toHaveLength(1);
		});

		it("explains a wrong-type clash and offers no button", () => {
			render(
				<Harness
					initial={layout({ type: "select", name: "name", values: ["a"] }, NOTES_FIELD)}
				/>,
			);

			expect(screen.getByRole("note")).toHaveTextContent('Dropdown "name"');
			expect(
				screen.queryByRole("button", { name: "Add them" }),
			).not.toBeInTheDocument();
		});
	});
});

describe("click outside", () => {
	it("closes the pane on a press inside an unrelated aside", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<>
				<Harness initial={layout({ type: "label", text: "a" })} />
				<aside>elsewhere</aside>
			</>,
		);
		await user.click(node(container, "elements.0"));
		expect(pane()).toBeInTheDocument();

		await user.click(screen.getByText("elsewhere"));

		expect(pane()).not.toBeInTheDocument();
	});
});
