import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SheetSchema } from "../-components/types";
import { requiredBlock } from "./descriptors";
import { TemplateBuilder } from "./TemplateBuilder";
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
	isLocked,
}: {
	initial: SheetSchema | Record<string, never>;
	onChange?: (next: SheetSchema) => void;
	isLocked?: boolean;
}) {
	const [schema, setSchema] = useState<SheetSchema | Record<string, never>>(initial);
	const history = useBuilderHistory(schema as SheetSchema, (next) => {
		setSchema(next);
		onChange?.(next);
	});
	return (
		<>
			<button type="button" onClick={() => setSchema(EXTERNAL)}>
				external edit
			</button>
			<TemplateBuilder schema={schema} history={history} isLocked={isLocked} />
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
const paneTab = (name: string) => screen.queryByRole("tab", { name });
const openTab = (user: ReturnType<typeof userEvent.setup>, name: string) =>
	user.click(inPane().getByRole("tab", { name }));

describe("add popover", () => {
	it("adds to the end of the template when nothing is selected, then selects the block and closes", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(<Harness initial={{}} onChange={onChange} />);

		await user.click(toolbarAdd());
		expect(
			within(picker() as HTMLElement).getByText("Adds to the end of the template."),
		).toBeVisible();
		await pick(user, "Section");

		expect(lastChange(onChange)).toEqual(layout({ type: "section", content: [] }));
		expect(picker()).not.toBeInTheDocument();
		await openTab(user, "Block");
		expect(inPane().getByRole("heading", { name: "Section" })).toBeInTheDocument();
	});

	it("only offers sections at the top of the template, and says so", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness
				initial={layout(
					{ type: "section", content: [] },
					{
						type: "repeater",
						name: "items",
						content: [{ type: "input", name: "field" }],
					},
				)}
			/>,
		);

		await user.click(toolbarAdd());
		const dialog = within(picker() as HTMLElement);

		expect(dialog.getByText(/top of the template/)).toBeInTheDocument();
		expect(dialog.getByText(/side by side/)).toBeInTheDocument();
		for (const name of ["Section", "Row", "Column", "Collapsible"]) {
			expect(dialog.getByRole("button", { name })).toBeEnabled();
		}
		expect(
			dialog.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
		).toEqual(["Layout"]);
		expect(dialog.queryByRole("button", { name: "Header" })).not.toBeInTheDocument();

		await user.keyboard("{Escape}");
		await user.click(node(container, "elements.1"));
		await user.click(toolbarAdd());
		expect(
			within(picker() as HTMLElement).getByRole("button", { name: "Header" }),
		).toBeEnabled();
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
		expect(dialog.queryByRole("button", { name: "Label" })).toBeNull();
	});

	it("adds a calculated field, whose saved name isn't tucked under Advanced outside a group", async () => {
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
		await pick(user, "Calculated field");

		expect(lastChange(onChange)).toEqual(
			layout({
				type: "section",
				content: [{ type: "text", name: "calculated", formula: 0 }],
			}),
		);
		const saved = inPane().getByRole("textbox", { name: "Saved as" });
		expect(saved.closest("details")).toBeNull();
		await openTab(user, "Block");
		expect(
			inPane().getByRole("heading", { name: /^Calculated field/ }),
		).toBeInTheDocument();
	});

	it("offers + Add field in a label-only group, and a field added there is one undo step named for the label", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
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
			{ type: "checkbox", name: "strength", attach_label: true },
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

		const names = () =>
			(
				lastChange(onChange).elements[0] as unknown as {
					content: { content: { name?: string }[] }[];
				}
			).content[0]?.content[1]?.name;
		await user.click(screen.getByRole("button", { name: "+ Add field" }));
		await pick(user, "Calculated field");
		expect(names()).toBe("strength");

		await user.click(node(container, "elements.0.content.0"));
		expect(inPane().getByRole("textbox", { name: "Saved as" })).toHaveValue("strength");
		const label = inPane().getByRole("textbox", { name: "Label" });
		await user.clear(label);
		await user.type(label, "Brawn{Enter}");
		expect(names()).toBe("brawn");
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
		await user.click(handles().getByRole("button", { name: "Insert before" }));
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
		expect(handles.getByRole("button", { name: "Insert left" })).toBeInTheDocument();
		expect(
			handles.queryByRole("button", { name: "Insert before" }),
		).not.toBeInTheDocument();
		expect(
			handles.queryByRole("button", { name: "Insert after" }),
		).not.toBeInTheDocument();

		await user.click(handles.getByRole("button", { name: "Insert right" }));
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
		it("opens on Settings with a Lists tab only for a block that has lists", async () => {
			const user = userEvent.setup();
			const { container } = render(<Harness initial={TWO_TABLES_AND_SECTION} />);

			await user.click(node(container, "elements.0"));
			expect(paneTab("Layers")).toBeInTheDocument();
			expect(paneTab("Block")).toBeInTheDocument();
			expect(paneTab("Settings")).toHaveAttribute("aria-selected", "true");
			await openTab(user, "Lists");
			expect(inPane().getByRole("group", { name: "Items" })).toBeInTheDocument();
			expect(inPane().getByRole("group", { name: "Columns" })).toBeInTheDocument();

			await user.click(node(container, "elements.2"));
			expect(paneTab("Lists")).not.toBeInTheDocument();
		});

		it("starts on Settings for another block, and keeps the tab for the same one", async () => {
			const user = userEvent.setup();
			const { container } = render(<Harness initial={TWO_TABLES_AND_SECTION} />);

			await user.click(node(container, "elements.0"));
			await openTab(user, "Lists");

			await user.click(node(container, "elements.0"));
			expect(paneTab("Lists")).toHaveAttribute("aria-selected", "true");

			await user.click(node(container, "elements.1"));
			expect(paneTab("Settings")).toHaveAttribute("aria-selected", "true");
		});
	});

	it("keeps a half-typed value when switching away with the Block tab", async () => {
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
		await user.type(field, "Skills");

		await openTab(user, "Block");

		expect(lastChange(onChange).elements[0]).toMatchObject({ text: "Skills" });
	});

	it("opens on selection, swaps content for another block, and shows the path", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness
				initial={layout({
					type: "section",
					content: [
						{ type: "label", text: "a" },
						{ type: "repeater", name: "r", content: [] },
					],
				})}
			/>,
		);
		expect(pane()).not.toBeInTheDocument();

		await user.click(node(container, "elements.0.content.0"));
		await openTab(user, "Block");
		expect(inPane().getByRole("heading", { name: "Label" })).toBeInTheDocument();
		expect(
			inPane().getByRole("navigation", { name: "Selected element" }),
		).toHaveTextContent("Section›Label");

		await user.click(node(container, "elements.0.content.1"));
		await openTab(user, "Block");
		expect(
			inPane().getByRole("heading", { name: 'Repeating rows "r"' }),
		).toBeInTheDocument();
		expect(
			inPane().getByRole("navigation", { name: "Selected element" }),
		).toHaveTextContent('Section›Repeating rows "r"');

		await user.click(node(container, "elements.0"));
		await openTab(user, "Block");
		expect(inPane().getByRole("heading", { name: "Section" })).toBeInTheDocument();
	});

	it("selects an ancestor from its breadcrumb", async () => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={SECTION} />);

		await user.click(node(container, "elements.0.content.0"));
		await openTab(user, "Block");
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
				user.click(screen.getByRole("region", { name: "Template canvas" })),
		],
	])("closes on %s", async (_name, close) => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={SECTION} />);
		await user.click(node(container, "elements.0"));
		expect(pane()).toBeInTheDocument();

		await close(user);

		expect(pane()).not.toBeInTheDocument();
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
		await openTab(user, "Block");
		expect(inPane().getByRole("button", { name: "Move up" })).toBeDisabled();
		await user.click(inPane().getByRole("button", { name: "Move down" }));
		expect(texts()).toEqual(["b", "a"]);

		await user.click(inPane().getByRole("button", { name: "Duplicate" }));
		expect(texts()).toEqual(["b", "a", "a"]);

		await user.click(inPane().getByRole("button", { name: "Delete" }));
		expect(texts()).toEqual(["b", "a"]);

		await user.click(node(container, "elements.0.content.0"));
		await openTab(user, "Block");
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
		await openTab(user, "Block");
		await user.click(inPane().getByRole("button", { name: "Insert after" }));
		await pick(user, "Text field");
		expect(types()).toEqual(["label", "input", "label"]);

		await user.click(node(container, "elements.0"));
		await openTab(user, "Block");
		await user.click(inPane().getByRole("button", { name: "Add inside" }));
		await pick(user, "Header");
		expect(types()).toEqual(["label", "input", "label", "header"]);
	});

	it("moves a block in a Row left and right", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout({
					type: "section",
					orient_children: "horizontal",
					content: [
						{ type: "input", name: "str" },
						{ type: "header", text: "Dex" },
					],
				})}
				onChange={onChange}
			/>,
		);

		await user.click(node(container, "elements.0.content.0"));
		await openTab(user, "Block");
		expect(inPane().getByRole("button", { name: "Move left" })).toBeDisabled();
		expect(inPane().queryByRole("button", { name: "Move up" })).not.toBeInTheDocument();
		await user.click(inPane().getByRole("button", { name: "Move right" }));

		const section = lastChange(onChange).elements[0] as unknown as { content: unknown };
		expect(typesOf(section.content)).toEqual(["header", "input"]);
	});

	describe("adding to a slot past the main one", () => {
		const TABLE = layout({
			type: "template_grid",
			name: "t",
			items: [{ key: "a", label: "A" }],
			template: [{ type: "input", name: "v" }],
		});

		it("adds a header cell to a Templated Table and never offers a label there", async () => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			const { container } = render(<Harness initial={TABLE} onChange={onChange} />);

			await user.click(node(container, "elements.0"));
			await openTab(user, "Block");
			await user.click(inPane().getByRole("button", { name: "Add header cell" }));
			expect(
				within(picker() as HTMLElement).queryByRole("button", { name: "Label" }),
			).not.toBeInTheDocument();
			await pick(user, "Text");

			const added = lastChange(onChange).elements[0] as unknown as {
				header: { type: string }[];
			};
			expect(typesOf(added.header)).toEqual(["text"]);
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

		it("disables Duplicate, Move up, and Move down where they would break the header rule", async () => {
			const user = userEvent.setup();
			const { container } = render(
				<Harness initial={grid({ type: "grid_header", content: [] }, ROW)} />,
			);

			await user.click(node(container, "elements.0.content.0"));
			await openTab(user, "Block");
			expect(inPane().getByRole("button", { name: "Duplicate" })).toBeDisabled();
			expect(inPane().getByRole("button", { name: "Move down" })).toBeDisabled();

			await user.click(node(container, "elements.0.content.1"));
			await openTab(user, "Block");
			expect(inPane().getByRole("button", { name: "Duplicate" })).toBeEnabled();
			expect(inPane().getByRole("button", { name: "Move up" })).toBeDisabled();
		});

		it("offers nothing ahead of a header row, and inserts between it and the row under it", async () => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			const { container } = render(
				<Harness
					initial={grid({ type: "grid_header", content: [] }, ROW)}
					onChange={onChange}
				/>,
			);
			const handles = () =>
				within(screen.getByRole("toolbar", { name: "Add around selected block" }));

			await user.click(node(container, "elements.0.content.0"));
			await openTab(user, "Block");
			for (const area of [inPane(), handles()]) {
				expect(
					area.queryByRole("button", { name: "Insert before" }),
				).not.toBeInTheDocument();
				expect(area.getByRole("button", { name: "Insert after" })).toBeInTheDocument();
				expect(area.getByRole("button", { name: "Add cell" })).toBeInTheDocument();
			}

			await user.click(node(container, "elements.0.content.1"));
			await openTab(user, "Block");
			await user.click(inPane().getByRole("button", { name: "Insert before" }));
			await pick(user, "Table row");

			const table = lastChange(onChange).elements[0] as unknown as {
				content: { type: string; key?: string }[];
			};
			expect(table.content.map((row) => row.key ?? row.type)).toEqual([
				"grid_header",
				"row_2",
				"row_1",
			]);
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

	it("undoes one conditional-style edit at a time", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout({ type: "header", text: "Stats" })}
				onChange={onChange}
			/>,
		);
		await user.click(node(container, "elements.0"));
		await user.click(inPane().getByRole("button", { name: "Add rule" }));
		await user.type(
			inPane().getByRole("textbox", { name: "CSS styles, rule 1" }),
			"color: red{Enter}",
		);

		await user.click(screen.getByRole("button", { name: "Undo" }));

		expect(lastChange(onChange)).toEqual(
			layout({
				type: "header",
				text: "Stats",
				style_when: [{ when: true, styles: {} }],
			}),
		);
		expect(inPane().getByRole("textbox", { name: "CSS styles, rule 1" })).toHaveValue(
			"",
		);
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

describe("while locked", () => {
	it("ignores shortcuts and outside presses, keeping the selection and history", async () => {
		const user = userEvent.setup();
		const initial = layout({ type: "label", text: "a" }, { type: "label", text: "b" });
		const onChange = vi.fn();
		const page = (isLocked: boolean) => (
			<>
				<Harness initial={initial} onChange={onChange} isLocked={isLocked} />
				<p>elsewhere</p>
			</>
		);
		const { container, rerender } = render(page(false));
		await user.click(node(container, "elements.0"));
		await user.keyboard("{Delete}");
		await user.click(node(container, "elements.0"));

		rerender(page(true));
		await user.keyboard("{Control>}z{/Control}{Delete}{Escape}");
		await user.click(screen.getByText("elsewhere"));

		expect(onChange).toHaveBeenCalledTimes(1);
		expect(pane()).toBeInTheDocument();

		rerender(page(false));
		await user.keyboard("{Control>}z{/Control}");

		expect(lastChange(onChange)).toEqual(initial);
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

describe("selection through undo and redo", () => {
	const labels = (...texts: string[]) =>
		layout(...texts.map((text) => ({ type: "label", text })));
	const texts = (fn: ReturnType<typeof vi.fn>) =>
		(lastChange(fn).elements as unknown as { text: string }[]).map((el) => el.text);
	const toolbar = () => within(screen.getByRole("toolbar", { name: /builder/i }));

	it("reselects the deleted block on undo", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness initial={labels("a", "b")} onChange={onChange} />,
		);
		await user.click(node(container, "elements.1"));
		await user.keyboard("{Delete}");

		await user.click(toolbar().getByRole("button", { name: "Undo" }));
		await user.keyboard("{Delete}");

		expect(texts(onChange)).toEqual(["a"]);
	});

	it("restores the selection after the edit on redo, whatever was selected since", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness initial={labels("a", "b", "c")} onChange={onChange} />,
		);
		await user.click(node(container, "elements.0"));
		await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
		await user.click(toolbar().getByRole("button", { name: "Undo" }));
		await user.click(node(container, "elements.2"));

		await user.click(toolbar().getByRole("button", { name: "Redo" }));
		await user.keyboard("{Delete}");

		expect(texts(onChange)).toEqual(["b", "c"]);
	});

	it("selects nothing when nothing was selected", async () => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={labels("a", "b")} />);
		await user.click(node(container, "elements.0"));
		await user.keyboard("{Delete}{Escape}");

		await user.click(toolbar().getByRole("button", { name: "Undo" }));

		expect(pane()).not.toBeInTheDocument();
	});

	it("keeps each Layers block open or collapsed", async () => {
		const user = userEvent.setup();
		const titled = (text: string) => ({
			type: "section",
			content: [{ type: "header", text }],
		});
		render(<Harness initial={layout(titled("A"), titled("B"), titled("C"))} />);
		const tree = () => within(screen.getByRole("treegrid", { name: "Layers" }));
		const header = (text: string) =>
			tree().queryByRole("row", { name: `Header · ${text}` });
		await user.click(screen.getByRole("button", { name: "Layers" }));
		await user.click(tree().getByRole("row", { name: "Section · A" }));
		await user.keyboard("{Delete}");
		await user.click(
			within(tree().getByRole("row", { name: "Section · B" })).getByRole("button", {
				name: /Collapse/,
			}),
		);

		await user.click(toolbar().getByRole("button", { name: "Undo" }));
		expect(header("A")).toBeInTheDocument();
		expect(header("B")).not.toBeInTheDocument();
		expect(header("C")).toBeInTheDocument();

		await user.click(toolbar().getByRole("button", { name: "Redo" }));
		expect(header("B")).not.toBeInTheDocument();
		expect(header("C")).toBeInTheDocument();

		await user.click(tree().getByRole("row", { name: "Section · B" }));
		await user.keyboard("{Delete}");
		expect(header("C")).toBeInTheDocument();
	});
});

describe("keys in the Lists area", () => {
	it("edits no block after a row is removed, but still undoes, redoes, and closes", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout(
					{
						type: "template_grid",
						name: "stats",
						items: [
							{ key: "str", label: "Strength" },
							{ key: "dex", label: "Dexterity" },
						],
						template: [{ type: "input", name: "v" }],
					},
					{ type: "label", text: "after" },
				)}
				onChange={onChange}
			/>,
		);
		await user.click(node(container, "elements.0"));
		await openTab(user, "Lists");
		await user.click(inPane().getByRole("button", { name: "Remove row 2" }));
		onChange.mockClear();

		expect(inPane().getByRole("button", { name: "Remove row 1" })).toHaveFocus();
		await user.keyboard(
			"{Delete}{Backspace}{Control>}d{/Control}{Alt>}{ArrowDown}{/Alt}{Alt>}{ArrowUp}{/Alt}",
		);
		expect(onChange).not.toHaveBeenCalled();

		const items = () =>
			(lastChange(onChange).elements[0] as unknown as { items: unknown[] }).items;
		await user.keyboard("{Control>}z{/Control}");
		expect(items()).toHaveLength(2);
		await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
		expect(items()).toHaveLength(1);
		await user.keyboard("{Escape}");
		expect(pane()).not.toBeInTheDocument();
	});
});

describe("messages", () => {
	it("stay with the pane open when pressed, and an error can be dismissed", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness
				initial={layout(NAME_FIELD, NOTES_FIELD, { type: "label", text: "a" })}
			/>,
		);
		await user.click(node(container, "elements.2"));
		await user.keyboard("{Delete}");

		await user.click(screen.getByText("Deleted Label.", { exact: false }));
		expect(pane()).toBeInTheDocument();

		await user.click(node(container, "elements.0"));
		await user.keyboard("{Delete}");
		await user.click(
			within(screen.getByRole("alert")).getByRole("button", { name: "Dismiss" }),
		);
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		expect(pane()).toBeInTheDocument();
	});
});

describe("rename notice", () => {
	const TOTAL = { type: "text", name: "total", formula: { ref: "str" } };
	const formulaOf = (schema: SheetSchema, index: number) =>
		(schema.elements[index] as { formula?: unknown }).formula;

	it("follows a label edit, survives the click that commits it, and undoes in one step", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout(
					{
						type: "group",
						content: [
							{ type: "label", text: "Str" },
							{ type: "input", name: "str" },
						],
					},
					TOTAL,
				)}
				onChange={onChange}
			/>,
		);
		await user.click(node(container, "elements.0"));
		const label = inPane().getByRole("textbox", { name: "Label" });
		await user.clear(label);
		await user.type(label, "Strength");
		await user.click(node(container, "elements.1"));

		expect(screen.getByRole("status")).toHaveTextContent(
			'Renamed "str" to "strength" and updated 1 reference.',
		);
		expect(formulaOf(lastChange(onChange), 1)).toEqual({ ref: "strength" });

		await user.click(
			within(screen.getByRole("status")).getByRole("button", { name: "Undo" }),
		);
		expect(lastChange(onChange).elements[0]).toMatchObject({
			content: [{ text: "Str" }, { name: "str" }],
		});
		expect(formulaOf(lastChange(onChange), 1)).toEqual({ ref: "str" });
	});

	it("names what a row key edit couldn't update, and warns about renamed options", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<Harness
				initial={layout(
					{
						type: "template_grid",
						name: "stats",
						items: [{ key: "str", label: "Strength" }],
						template: [{ type: "input", name: "mod" }],
					},
					{ type: "select", name: "pick", values: ["str"] },
					{ type: "input", name: "typed" },
					{ type: "text", name: "a", formula: { ref: "stats.$(pick).mod" } },
					{ type: "text", name: "b", formula: { ref: "stats.$(typed).mod" } },
				)}
				onChange={onChange}
			/>,
		);
		await user.click(node(container, "elements.0"));
		await openTab(user, "Lists");
		const key = inPane().getByRole("textbox", { name: "Row 1 key" });
		await user.clear(key);
		await user.type(key, "might{Enter}");

		expect(screen.getByRole("status")).toHaveTextContent(
			'Renamed "str" to "might" and updated 1 reference. Characters who had picked the old option will need to pick it again after upgrading. Some references couldn\'t be updated in Calculated field "b". Update them in the Code tab.',
		);
		expect(lastChange(onChange).elements[1]).toMatchObject({ values: ["might"] });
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

		await openTab(user, "Settings");
		await openTab(user, "Lists");

		expect(inPane().getByRole("textbox", { name: "Row 2 label" })).not.toHaveFocus();

		await openTab(user, "Settings");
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
		await openTab(user, "Block");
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
		await openTab(user, "Block");

		expect(inPane().getByText("Required")).toBeInTheDocument();
		expect(inPane().getByRole("button", { name: "Delete" })).toBeDisabled();
		expect(
			inPane().getByText("Every template needs a Name field."),
		).toBeInTheDocument();

		await user.keyboard("{Delete}");

		expect(screen.getByRole("alert")).toHaveTextContent(
			"Every template needs a Name field.",
		);
		expect(onChange).not.toHaveBeenCalled();

		await user.click(node(container, "elements.0"));
		await openTab(user, "Block");

		expect(inPane().getByRole("button", { name: "Delete" })).toBeDisabled();
		expect(inPane().queryByText("Required")).not.toBeInTheDocument();
	});

	it("shows Saved as read-only on the required control and, through its group, on the group", async () => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={REQUIRED} />);

		await user.click(node(container, `${GROUP_PATH}.content.1`));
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

		expect(screen.getByRole("note")).toHaveTextContent("it has 2 Name fields");
		await user.click(node(container, "elements.1"));
		await openTab(user, "Block");
		expect(inPane().getByRole("button", { name: "Delete" })).toBeEnabled();
		await user.keyboard("{Delete}");

		expect(typesOf(lastChange(onChange).elements)).toEqual(["input", "textarea"]);
		expect(screen.queryByRole("note")).not.toBeInTheDocument();
	});

	it.each([
		[
			"Rich text",
			{ type: "textarea", name: "bio", live: true },
			{ type: "textarea", name: "bio", richtext: true },
		],
		[
			"Allow negative",
			{
				type: "input",
				name: "hp",
				value_type: "int",
				allow_negative: true,
				default: -5,
			},
			{ type: "input", name: "hp", value_type: "int" },
		],
	])(
		"ticking %s over drops the key that no longer fits, in one undo step",
		async (label, before, after) => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			const { container } = render(
				<Harness initial={layout(before)} onChange={onChange} />,
			);

			await user.click(node(container, "elements.0"));
			await user.click(inPane().getByLabelText(label));

			expect(lastChange(onChange).elements).toEqual([after]);
			if (label === "Allow negative") {
				expect(inPane().getByLabelText("Default")).toHaveValue("");
			}

			await user.click(toolbarUndo());
			expect(lastChange(onChange).elements).toEqual([before]);
		},
	);

	describe("on an empty template", () => {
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
			expect(paneTab("Settings")).toHaveAttribute("aria-selected", "true");
			expect(screen.queryByRole("note")).not.toBeInTheDocument();
			await openTab(user, "Block");
			expect(inPane().getByRole("heading", { name: "Section" })).toBeInTheDocument();

			await user.click(toolbarUndo());
			expect(lastChange(onChange)).toEqual({});
			expect(toolbarUndo()).toBeDisabled();
			expect(field("Add them")).toBeInTheDocument();
		});
	});

	describe("on a template missing required fields", () => {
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
				"This template can't be published until it has a Notes field.",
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

describe("layers", () => {
	const TWO = layout(
		{ type: "section", content: [{ type: "header", text: "One" }] },
		{ type: "section", content: [{ type: "header", text: "Two" }] },
	);
	const layersButton = () => screen.getByRole("button", { name: "Layers" });
	const tree = () => screen.getByRole("treegrid", { name: "Layers" });
	const row = (name: string) => within(tree()).getByRole("row", { name });
	const queryRow = (name: string) => within(tree()).queryByRole("row", { name });
	const openLayers = async (user: ReturnType<typeof userEvent.setup>) => {
		await user.click(layersButton());
		await waitFor(() => expect(tree()).toContainElement(focused()));
	};
	const focused = () => document.activeElement as HTMLElement;

	it("opens with nothing selected, focuses the first row without selecting it", async () => {
		const user = userEvent.setup();
		render(<Harness initial={TWO} />);
		expect(pane()).not.toBeInTheDocument();

		await openLayers(user);

		expect(row("Section · One")).toHaveFocus();
		expect(row("Section · One")).toHaveAttribute("aria-selected", "false");
		expect(inPane().getAllByRole("tab")).toHaveLength(1);
		expect(inPane().getByText("Select a block to edit it.")).toBeInTheDocument();
	});

	it.each([
		[
			"Esc from the tree",
			async (user: ReturnType<typeof userEvent.setup>) => user.keyboard("{Escape}"),
		],
		[
			"Esc from outside the tree",
			async (user: ReturnType<typeof userEvent.setup>) => {
				(document.activeElement as HTMLElement).blur();
				await user.keyboard("{Escape}");
			},
		],
		[
			"a press on bare page",
			async (user: ReturnType<typeof userEvent.setup>) => user.click(document.body),
		],
	])("closes with nothing selected on %s", async (_name, close) => {
		const user = userEvent.setup();
		render(<Harness initial={TWO} />);
		await openLayers(user);

		await close(user);

		expect(pane()).not.toBeInTheDocument();
	});

	it("closes and deselects in one press, and reopens on Settings", async () => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={TWO} />);
		await openLayers(user);
		await user.click(row("Section · One"));

		await user.click(inPane().getByRole("button", { name: "Close" }));
		expect(pane()).not.toBeInTheDocument();

		await user.click(node(container, "elements.1"));
		expect(paneTab("Settings")).toHaveAttribute("aria-selected", "true");
	});

	it("stays open on Layers after the only block is deleted from the tree", async () => {
		const user = userEvent.setup();
		render(<Harness initial={layout({ type: "label", text: "a" })} />);
		await openLayers(user);
		await user.click(row("Label · a"));

		await user.keyboard("{Delete}");

		expect(inPane().getByText("Select a block to edit it.")).toBeInTheDocument();
		expect(inPane().getByText("No blocks yet.")).toBeInTheDocument();
	});

	it("selects as the arrow keys move, keeping focus in the tree", async () => {
		const user = userEvent.setup();
		render(<Harness initial={TWO} />);
		await openLayers(user);

		await user.keyboard("{ArrowDown}");

		expect(row("Header · One")).toHaveFocus();
		expect(row("Header · One")).toHaveAttribute("aria-selected", "true");
		await user.keyboard("{ArrowDown}");
		expect(row("Section · Two")).toHaveFocus();
		expect(row("Section · Two")).toHaveAttribute("aria-selected", "true");
	});

	it("never selects a slot row or a block of an unknown type", async () => {
		const user = userEvent.setup();
		render(
			<Harness
				initial={layout(
					{ type: "repeater", name: "r", content: [] },
					{ type: "hologram" },
				)}
			/>,
		);
		await openLayers(user);

		await user.click(row("hologram"));
		expect(inPane().getByText("Select a block to edit it.")).toBeInTheDocument();

		await user.click(row("Repeating rows · r"));
		await user.keyboard("{ArrowDown}");
		expect(row("Row template")).toHaveFocus();
		expect(row("Row template")).not.toHaveAttribute("aria-selected");
		expect(row("Repeating rows · r")).toHaveAttribute("aria-selected", "true");
	});

	it.each(["Row template", "hologram"])(
		"doesn't edit the still-selected block while the %s row has focus",
		async (name) => {
			const user = userEvent.setup();
			const onChange = vi.fn();
			render(
				<Harness
					initial={layout(
						{ type: "repeater", name: "r", content: [] },
						{ type: "hologram" },
					)}
					onChange={onChange}
				/>,
			);
			await openLayers(user);
			await user.click(row("Repeating rows · r"));
			await user.keyboard("{Control>}d{/Control}");
			await waitFor(() => expect(row("Repeating rows · r_2")).toHaveFocus());
			await user.click(row("Repeating rows · r"));
			if (name === "Row template") await user.keyboard("{ArrowDown}");
			else await user.click(row(name));
			expect(row(name)).toHaveFocus();
			onChange.mockClear();

			await user.keyboard(
				"{Delete}{Backspace}{Control>}d{/Control}{Meta>}d{/Meta}{Alt>}{ArrowDown}{/Alt}{Alt>}{ArrowUp}{/Alt}",
			);

			expect(onChange).not.toHaveBeenCalled();
			expect(row(name)).toHaveFocus();
			expect(row("Repeating rows · r")).toHaveAttribute("aria-selected", "true");

			await user.keyboard("{Escape}");
			expect(pane()).not.toBeInTheDocument();
			await user.keyboard("{Control>}z{/Control}");
			expect(lastChange(onChange).elements).toHaveLength(2);
		},
	);

	it("opens the ancestors of the selected block each time Layers is pressed", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness
				initial={layout({
					type: "section",
					content: [{ type: "section", content: [{ type: "header", text: "Deep" }] }],
				})}
			/>,
		);
		await user.click(node(container, "elements.0.content.0.content.0"));
		await openLayers(user);
		await waitFor(() => expect(row("Header · Deep")).toHaveFocus());

		await user.click(within(row("Section")).getByRole("button", { name: /Collapse/ }));
		expect(queryRow("Header · Deep")).not.toBeInTheDocument();
		await openLayers(user);

		await waitFor(() => expect(row("Header · Deep")).toHaveFocus());
	});

	it("keeps a later sibling open when a block before it is duplicated", async () => {
		const user = userEvent.setup();
		render(<Harness initial={TWO} />);
		await openLayers(user);
		await user.click(row("Section · One"));

		await user.keyboard("{Control>}d{/Control}");

		expect(within(tree()).getAllByRole("row", { name: "Section · One" })).toHaveLength(
			2,
		);
		expect(row("Header · Two")).toBeInTheDocument();
	});

	it("reveals the row of a block selected on the canvas, and takes tree focus with it", async () => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={TWO} />);
		await openLayers(user);
		await user.click(
			within(row("Section · Two")).getByRole("button", { name: /Collapse/ }),
		);
		expect(queryRow("Header · Two")).not.toBeInTheDocument();

		await user.click(node(container, "elements.1.content.0"));

		expect(row("Header · Two")).toHaveAttribute("aria-selected", "true");
		await waitFor(() => expect(row("Header · Two")).toHaveFocus());
	});

	it("moves the block with Alt+Down, and focus and expansion follow it", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(<Harness initial={TWO} onChange={onChange} />);
		await openLayers(user);
		await user.click(
			within(row("Section · Two")).getByRole("button", { name: /Collapse/ }),
		);
		await user.click(row("Section · One"));

		await user.keyboard("{Alt>}{ArrowDown}{/Alt}");

		expect(lastChange(onChange).elements).toEqual([...TWO.elements].reverse());
		expect(onChange).toHaveBeenCalledTimes(1);
		await waitFor(() => expect(row("Section · One")).toHaveFocus());
		expect(row("Section · One")).toHaveAttribute("aria-selected", "true");
		expect(row("Header · One")).toBeInTheDocument();
		expect(queryRow("Header · Two")).not.toBeInTheDocument();
	});

	it("passes the builder's shortcuts through, moving focus to what becomes selected", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(<Harness initial={TWO} onChange={onChange} />);
		await openLayers(user);
		await user.click(row("Section · One"));

		await user.keyboard("{Control>}d{/Control}");
		expect(lastChange(onChange).elements).toHaveLength(3);
		await waitFor(() =>
			expect(
				within(tree()).getAllByRole("row", { name: "Section · One" })[1],
			).toHaveFocus(),
		);

		await user.keyboard("{Delete}{Delete}");
		expect(lastChange(onChange).elements).toHaveLength(1);
		await waitFor(() => expect(row("Section · One")).toHaveFocus());
		expect(row("Section · One")).toHaveAttribute("aria-selected", "true");

		await user.keyboard("{Control>}z{/Control}");
		expect(lastChange(onChange).elements).toHaveLength(2);
	});

	const FIELD_AND_ROWS = layout({
		type: "section",
		content: [
			{ type: "input", name: "qty" },
			{ type: "repeater", name: "gear", content: [{ type: "input", name: "qty" }] },
		],
	});
	// Arrows through drop targets until the one with this label, then drops there.
	const dragByKeyboard = async (
		user: ReturnType<typeof userEvent.setup>,
		rowName: string,
		target: string,
	) => {
		within(row(rowName))
			.getByRole("button", { name: `Drag ${rowName}` })
			.focus();
		await user.keyboard("{Enter}");
		for (let i = 0; i < 30; i++) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
			if (focused().getAttribute("aria-label") === target) break;
			await user.keyboard("{ArrowDown}");
		}
		expect(focused()).toHaveAttribute("aria-label", target);
		await user.keyboard("{Enter}");
	};

	it("drags a field into repeating rows, warns about its values, and can undo", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(<Harness initial={FIELD_AND_ROWS} onChange={onChange} />);
		await openLayers(user);

		await dragByKeyboard(user, "Text field · qty", "Drop on Repeating rows · gear");

		const [section] = lastChange(onChange).elements as { content: unknown[] }[];
		expect(section.content).toEqual([
			{
				type: "repeater",
				name: "gear",
				content: [
					{ type: "input", name: "qty" },
					{ type: "input", name: "qty_2" },
				],
			},
		]);
		expect(screen.getByRole("status")).toHaveTextContent(
			'Moved Text field "qty" into repeating rows. Values already saved for it won\'t carry over, and formulas that refer to it may need updating. Renamed "qty" to "qty_2".',
		);
		await waitFor(() => expect(row("Text field · qty_2")).toHaveFocus());
		expect(row("Text field · qty_2")).toHaveAttribute("aria-selected", "true");

		await user.click(
			within(screen.getByRole("status")).getByRole("button", { name: "Undo" }),
		);
		expect(lastChange(onChange)).toEqual(FIELD_AND_ROWS);
		expect(screen.queryByRole("status")).not.toBeInTheDocument();
	});

	it("doesn't offer repeating rows as a drop target for a required field", async () => {
		const user = userEvent.setup();
		render(
			<Harness
				initial={layout(
					{
						type: "section",
						content: [NAME_FIELD, { type: "repeater", name: "gear", content: [] }],
					},
					{ type: "section", content: [{ type: "header", text: "Other" }] },
				)}
			/>,
		);
		await openLayers(user);
		within(row("Text field · name, required"))
			.getByRole("button", { name: "Drag Text field · name, required" })
			.focus();
		await user.keyboard("{Enter}");

		const offered = new Set<string | null>();
		for (let i = 0; i < 30; i++) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
			const target = focused().getAttribute("aria-label");
			if (offered.has(target)) break;
			offered.add(target);
			await user.keyboard("{ArrowDown}");
		}
		await user.keyboard("{Escape}");

		expect(offered).toContain("Drop on Section · Other");
		expect(offered).not.toContain("Drop on Repeating rows · gear");
	});

	it("keeps blocks open or collapsed after a drop between lists", async () => {
		const user = userEvent.setup();
		const titled = (text: string, ...content: unknown[]) => ({
			type: "section",
			content: [{ type: "header", text }, ...content],
		});
		render(
			<Harness
				initial={layout(titled("A", titled("Moved"), titled("After")), titled("B"))}
			/>,
		);
		await openLayers(user);
		await user.click(
			within(row("Section · Moved")).getByRole("button", { name: /Expand/ }),
		);

		await dragByKeyboard(user, "Section · Moved", "Drop on Section · B");

		await waitFor(() => expect(row("Section · Moved")).toHaveFocus());
		expect(row("Header · Moved")).toBeInTheDocument();
		expect(queryRow("Header · After")).not.toBeInTheDocument();

		await user.keyboard("{Control>}z{/Control}");
		expect(row("Header · Moved")).toBeInTheDocument();
		expect(queryRow("Header · After")).not.toBeInTheDocument();
	});

	it("switches from Settings to Layers, and stays there when the tree selects", async () => {
		const user = userEvent.setup();
		const { container } = render(<Harness initial={TWO} />);
		await user.click(node(container, "elements.0"));

		await openLayers(user);
		expect(row("Section · One")).toHaveFocus();
		await user.click(row("Header · One"));

		expect(paneTab("Layers")).toHaveAttribute("aria-selected", "true");
		expect(row("Header · One")).toHaveAttribute("aria-selected", "true");
	});
});

describe("click outside", () => {
	it("saves the field being typed in before closing", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		const { container } = render(
			<>
				<Harness
					initial={layout({ type: "header", text: "Stats" })}
					onChange={onChange}
				/>
				<p>elsewhere</p>
			</>,
		);
		await user.click(node(container, "elements.0"));
		const text = inPane().getByRole("textbox", { name: "Text" });
		await user.clear(text);
		await user.type(text, "Skills");

		await user.click(screen.getByText("elsewhere"));

		expect(pane()).not.toBeInTheDocument();
		expect(lastChange(onChange)).toEqual(layout({ type: "header", text: "Skills" }));
	});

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
