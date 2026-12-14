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
const crumbs = () => screen.getByRole("navigation", { name: "Selected element" });
const palette = () => screen.getByRole("navigation", { name: "Elements" });
const lastChange = (fn: ReturnType<typeof vi.fn>) =>
	fn.mock.lastCall?.[0] as SheetSchema;

describe("palette insertion", () => {
	it("adds to the end of the sheet when nothing is selected, and selects the new block", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(<Harness initial={{}} onChange={onChange} />);

		await user.click(within(palette()).getByRole("button", { name: "Section" }));

		expect(lastChange(onChange)).toEqual(layout({ type: "section", content: [] }));
		expect(within(crumbs()).getByText("Section")).toHaveAttribute("aria-current");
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
		await user.click(within(palette()).getByRole("button", { name: "Header" }));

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
		await user.click(within(palette()).getByRole("button", { name: "Header" }));

		const content = (
			lastChange(onChange).elements[0] as unknown as { content: { type: string }[] }
		).content;
		expect(content.map((child) => child.type)).toEqual(["input", "header", "label"]);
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
			within(palette()).getByRole("button", { name: "Add/remove row button" });

		expect(rowButton()).toBeDisabled();
		await user.click(node(container, "elements.0"));
		expect(rowButton()).toBeEnabled();
	});
});

describe("selection and history", () => {
	it("undoes and redoes through the toolbar", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(<Harness initial={{}} onChange={onChange} />);
		await user.click(within(palette()).getByRole("button", { name: "Section" }));

		await user.click(screen.getByRole("button", { name: "Undo" }));
		expect(lastChange(onChange)).toEqual({});
		expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();

		await user.click(screen.getByRole("button", { name: "Redo" }));
		expect(lastChange(onChange)).toEqual(layout({ type: "section", content: [] }));
	});

	it("deselects when blank canvas is clicked", async () => {
		const user = userEvent.setup();
		const { container } = render(
			<Harness initial={layout({ type: "section", content: [] })} />,
		);
		await user.click(node(container, "elements.0"));
		expect(within(crumbs()).getByText("Section")).toBeInTheDocument();

		await user.click(screen.getByRole("region", { name: "Sheet canvas" }));

		expect(within(crumbs()).getByText("Nothing selected")).toBeInTheDocument();
	});

	it("clears a selection an outside edit invalidated, and the history with it", async () => {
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
		await user.click(within(palette()).getByRole("button", { name: "Header" }));
		expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();

		await user.click(screen.getByRole("button", { name: "external edit" }));

		expect(within(crumbs()).getByText("Nothing selected")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
	});
});
