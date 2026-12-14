import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SheetSchema } from "../-components/types";
import type { NodePath } from "./paths";
import { type SelectionActions, SelectionBar } from "./SelectionBar";

const schema = {
	schema_version: 1,
	elements: [
		{
			type: "section",
			content: [
				{
					type: "row",
					content: [
						{ type: "input", name: "str" },
						{ type: "input", name: "dex" },
					],
				},
			],
		},
	],
} as unknown as SheetSchema;

const FIRST_INPUT: NodePath = ["elements", 0, "content", 0, "content", 0];

function setup(
	selection: NodePath | null = FIRST_INPUT,
	flags = { canUndo: true, canRedo: true },
) {
	const actions: SelectionActions = {
		onUndo: vi.fn(),
		onRedo: vi.fn(),
		onInsertBefore: vi.fn(),
		onInsertAfter: vi.fn(),
		onMove: vi.fn(),
		onDuplicate: vi.fn(),
		onDelete: vi.fn(),
		onSelectParent: vi.fn(),
		onDeselect: vi.fn(),
	};
	const onSelect = vi.fn();
	render(
		<>
			<input aria-label="elsewhere" />
			<SelectionBar
				schema={schema}
				selection={selection}
				{...flags}
				actions={actions}
				onSelect={onSelect}
			/>
		</>,
	);
	return { actions, onSelect, user: userEvent.setup() };
}

describe("breadcrumbs", () => {
	it("shows the path to the selection and selects an ancestor on click", async () => {
		const { onSelect, user } = setup();

		expect(screen.getByText('Input "str"')).toHaveAttribute("aria-current");
		await user.click(screen.getByRole("button", { name: "Row" }));

		expect(onSelect).toHaveBeenCalledWith(["elements", 0, "content", 0]);
		expect(screen.getByRole("button", { name: "Section" })).toBeInTheDocument();
	});
});

describe("actions menu", () => {
	it("runs the chosen action", async () => {
		const { actions, user } = setup();
		await user.click(screen.getByRole("button", { name: "Block actions" }));
		await user.click(screen.getByRole("menuitem", { name: "Move down" }));

		expect(actions.onMove).toHaveBeenCalledWith(1);
	});

	it("disables moves past the ends and selecting a parent from the sheet root", async () => {
		const { user } = setup(["elements", 0]);
		await user.click(screen.getByRole("button", { name: "Block actions" }));

		expect(screen.getByRole("menuitem", { name: "Move up" })).toHaveAttribute(
			"aria-disabled",
		);
		expect(screen.getByRole("menuitem", { name: "Move down" })).toHaveAttribute(
			"aria-disabled",
		);
		expect(screen.getByRole("menuitem", { name: "Select parent" })).toHaveAttribute(
			"aria-disabled",
		);
		expect(screen.getByRole("menuitem", { name: "Duplicate" })).not.toHaveAttribute(
			"aria-disabled",
		);
	});
});

describe("keyboard shortcuts", () => {
	it.each([
		["{Delete}", "onDelete", []],
		["{Backspace}", "onDelete", []],
		["{Control>}z{/Control}", "onUndo", []],
		["{Meta>}{Shift>}z{/Shift}{/Meta}", "onRedo", []],
		["{Control>}d{/Control}", "onDuplicate", []],
		["{Alt>}{ArrowUp}{/Alt}", "onMove", [-1]],
		["{Alt>}{ArrowDown}{/Alt}", "onMove", [1]],
		["{Escape}", "onDeselect", []],
	] as const)("%s runs %s", async (keys, action, args) => {
		const { actions, user } = setup();

		await user.keyboard(keys);

		expect(actions[action]).toHaveBeenCalledWith(...args);
	});

	it("leaves keys alone while typing in a field", async () => {
		const { actions, user } = setup();

		await user.click(screen.getByLabelText("elsewhere"));
		await user.keyboard("ab{Backspace}{Escape}{Control>}z{/Control}");

		for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
	});

	it("does nothing to a selection that doesn't exist", async () => {
		const { actions, user } = setup(null);

		await user.keyboard("{Delete}{Escape}{Control>}d{/Control}");

		expect(actions.onDelete).not.toHaveBeenCalled();
		expect(actions.onDeselect).not.toHaveBeenCalled();
		expect(actions.onDuplicate).not.toHaveBeenCalled();
	});
});
