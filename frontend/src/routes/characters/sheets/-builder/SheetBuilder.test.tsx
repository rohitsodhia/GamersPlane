import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SheetSchema } from "../-components/types";
import { SheetBuilder } from "./SheetBuilder";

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
		for (const name of ["Group", "Input", "Header", "Repeater"]) {
			expect(dialog.getByRole("button", { name })).toBeDisabled();
		}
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

	it("disables a type the target slot doesn't accept", async () => {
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
		const rowButton = () =>
			within(picker() as HTMLElement).getByRole("button", {
				name: "Add/remove row button",
			});

		await user.click(toolbarAdd());
		expect(rowButton()).toBeDisabled();

		await user.click(node(container, "elements.0"));
		await user.click(toolbarAdd());
		expect(rowButton()).toBeEnabled();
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
});

describe("edit pane", () => {
	const SECTION = layout({
		type: "section",
		content: [
			{ type: "label", text: "a" },
			{ type: "label", text: "b" },
		],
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
		await pick(user, "Input");
		expect(types()).toEqual(["label", "input", "label"]);

		await user.click(node(container, "elements.0"));
		await user.click(inPane().getByRole("button", { name: "Add inside" }));
		await pick(user, "Header");
		expect(types()).toEqual(["label", "input", "label", "header"]);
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

describe("grid item label click", () => {
	it("selects the grid and focuses that item's label field in the pane", async () => {
		const user = userEvent.setup();
		render(
			<Harness
				initial={layout({
					type: "grid",
					name: "stats",
					items: [
						{ key: "str", label: "Strength" },
						{ key: "dex", label: "Dexterity" },
					],
					row: [{ type: "input", name: "v" }],
				})}
			/>,
		);

		await user.click(screen.getByText("Dexterity"));

		expect(inPane().getByRole("textbox", { name: "Row 2 label" })).toHaveFocus();
	});
});
