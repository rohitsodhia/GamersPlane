import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { NodePath } from "../-components/node-path";
import type { SheetSchema } from "../-components/types";
import { Inspector } from "./Inspector";
import { getNode } from "./paths";
import { setKey } from "./tree-ops";
import { useBuilderHistory } from "./use-builder-history";

const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

const FIELDS = [
	{ type: "input", name: "hp" },
	{ type: "textarea", name: "bio" },
	{ type: "textarea", name: "story", richtext: true },
];

const labelSheet = (roll?: unknown) =>
	layout({ type: "label", text: "Perception", ...(roll ? { roll } : {}) }, ...FIELDS);

const FIRST: NodePath = ["elements", 0];

/** The inspector over a real document, so edits and undo behave as in the builder. */
function Harness({
	initial,
	selection,
	writes,
	onSchema,
}: {
	initial: SheetSchema;
	selection: NodePath;
	writes: (key: string, value: unknown) => void;
	onSchema: (schema: SheetSchema) => void;
}) {
	const [schema, setSchema] = useState(initial);
	const history = useBuilderHistory(schema, setSchema);
	onSchema(schema);
	return (
		<>
			<button type="button" onClick={history.undo}>
				Undo
			</button>
			<Inspector
				schema={schema}
				selection={selection}
				onSetKey={(key, value) => {
					writes(key, value);
					history.commit(setKey(schema, selection, key, value).schema);
				}}
				onEdit={() => {}}
			/>
		</>
	);
}

function setup(initial: SheetSchema, selection: NodePath = FIRST) {
	const writes = vi.fn();
	let current = initial;
	render(
		<Harness
			initial={initial}
			selection={selection}
			writes={writes}
			onSchema={(schema) => {
				current = schema;
			}}
		/>,
	);
	const stored = (key = "roll") =>
		(getNode(current, selection) as unknown as Record<string, unknown>)[key];
	return { stored, writes, user: userEvent.setup() };
}

const dice = () => screen.getByRole("textbox", { name: "Dice" });
const reason = () => screen.getByRole("textbox", { name: "Reason" });
const advantage = () =>
	screen.getByRole("checkbox", { name: "Offer advantage and disadvantage" });

async function retype(
	user: ReturnType<typeof userEvent.setup>,
	field: HTMLElement,
	text: string,
) {
	await user.clear(field);
	// `{` starts a special key in `user.type`.
	await user.type(field, `${text.replaceAll("{", "{{")}{Enter}`);
}

describe("Rollable", () => {
	it("writes a d20 when turned on, removes the key when off, and undo restores it", async () => {
		const { stored, user } = setup(labelSheet());
		const toggle = screen.getByRole("checkbox", { name: "Rollable" });

		await user.click(toggle);
		expect(stored()).toEqual({ dice: "1d20" });
		expect(dice()).toHaveAttribute("name", "builder_label_roll_dice");

		await user.click(toggle);
		expect(stored()).toBeUndefined();
		expect(screen.queryByRole("textbox", { name: "Dice" })).toBeNull();

		await user.click(screen.getByRole("button", { name: "Undo" }));
		expect(stored()).toEqual({ dice: "1d20" });
		expect(dice()).toHaveValue("1d20");
	});

	it("edits a Templated Table's label_roll", async () => {
		const { stored, user } = setup(
			layout({ type: "template_grid", name: "g", items: [], template: [] }),
		);

		await user.click(screen.getByRole("checkbox", { name: "Rollable row labels" }));

		expect(stored("label_roll")).toEqual({ dice: "1d20" });
		expect(reason()).toHaveAttribute("placeholder", "The row's label");
	});

	it("leaves a roll it can't hold to the Code tab", () => {
		setup(labelSheet({ reason: "half written" }));

		expect(screen.queryByRole("checkbox", { name: "Rollable" })).toBeNull();
	});
});

async function choose(
	user: ReturnType<typeof userEvent.setup>,
	select: string,
	option: string,
) {
	await user.click(screen.getByRole("button", { name: new RegExp(select) }));
	await user.click(await screen.findByRole("option", { name: option }));
}

const iconSelect = () => screen.getByRole("button", { name: /Icon position/ });

describe("roll options", () => {
	it("leaves defaults out of the JSON and keeps keys it doesn't know", async () => {
		const { stored, user } = setup(labelSheet({ dice: "1d20", extra: 1 }));

		await user.click(advantage());
		await choose(user, "When rolled", "Add to the last roll");
		await choose(user, "Icon position", "Right, middle");
		await retype(user, reason(), "Listen");
		expect(stored()).toEqual({
			dice: "1d20",
			extra: 1,
			advantage: true,
			mode: "add",
			icon: { x: "end" },
			reason: "Listen",
		});

		await user.click(advantage());
		await choose(user, "When rolled", "Start a new roll");
		await choose(user, "Icon position", "After the text (default)");
		await user.clear(reason());
		await user.tab();
		expect(stored()).toEqual({ dice: "1d20", extra: 1 });
	});

	it("writes Left, middle out, since no icon means after the text", async () => {
		const { stored, user } = setup(labelSheet({ dice: "1d20" }));
		expect(iconSelect()).toHaveTextContent("After the text (default)");

		await choose(user, "Icon position", "Left, middle");

		expect(stored()).toEqual({ dice: "1d20", icon: { x: "start" } });
		expect(iconSelect()).toHaveTextContent("Left, middle");
	});

	it("shows a stored spot with one axis and writes only the non-default axes", async () => {
		const { stored, user } = setup(labelSheet({ dice: "1d20", icon: { y: "end" } }));
		expect(iconSelect()).toHaveTextContent("Left, bottom");

		await choose(user, "Icon position", "Right, top");
		expect(stored()).toEqual({ dice: "1d20", icon: { x: "end", y: "start" } });

		await choose(user, "Icon position", "Left, top");
		expect(stored()).toEqual({ dice: "1d20", icon: { y: "start" } });
	});

	it("defaults a group to Right, middle without listing that spot twice", async () => {
		const { stored, user } = setup(
			layout({
				type: "group",
				content: [],
				roll: { dice: "1d20", icon: { x: "end" } },
			}),
		);
		expect(iconSelect()).toHaveTextContent("Right, middle (default)");

		await choose(user, "Icon position", "Left, middle");
		expect(stored()).toEqual({ dice: "1d20", icon: { x: "start" } });

		await user.click(iconSelect());
		expect(screen.queryByRole("option", { name: "Right, middle" })).toBeNull();
		await user.click(screen.getByRole("option", { name: "Right, middle (default)" }));
		expect(stored()).toEqual({ dice: "1d20" });
	});
});

describe("rejected values", () => {
	it.each([
		["1d20+", "valid dice expression"],
		["", "Dice is required."],
	])("shows why %j can't be dice and doesn't save it", async (text, message) => {
		const { writes, user } = setup(labelSheet({ dice: "1d20" }));

		await user.clear(dice());
		if (text) await user.type(dice(), text);
		// Past the Insert field button too, which holds the value while focused.
		await user.tab();
		await user.tab();

		expect(screen.getByRole("alert")).toHaveTextContent(message);
		expect(writes).not.toHaveBeenCalled();
	});

	it("refuses advantage without a single d20, then takes a fixed draft with it", async () => {
		const { stored, writes, user } = setup(labelSheet({ dice: "2d6" }));

		await user.click(advantage());
		expect(screen.getByRole("alert")).toHaveTextContent("no single d20");
		expect(advantage()).toHaveAccessibleDescription(/no single d20/);
		expect(advantage()).not.toBeChecked();
		expect(writes).not.toHaveBeenCalled();

		await retype(user, dice(), "1d20");
		await user.click(advantage());
		expect(stored()).toEqual({ dice: "1d20", advantage: true });

		await retype(user, dice(), "1d8");
		expect(screen.getByRole("alert")).toHaveTextContent("no single d20");
		await user.click(advantage());
		expect(stored()).toEqual({ dice: "1d8" });
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("doesn't save a reason with an unterminated ref", async () => {
		const { writes, user } = setup(labelSheet({ dice: "1d20" }));

		await retype(user, reason(), "${hp");

		expect(screen.getByRole("alert")).toHaveTextContent("unterminated");
		expect(writes).not.toHaveBeenCalled();
	});
});

describe("unknown refs", () => {
	it("saves them with a warning, which the stored value also raises", async () => {
		const { stored, user } = setup(
			labelSheet({ dice: "1d20", reason: "${gone} check" }),
		);
		expect(screen.getByText(/\$\{gone\} doesn't resolve/)).toBeInTheDocument();

		await retype(user, dice(), "1d20+${later}");

		expect(stored()).toMatchObject({ dice: "1d20+${later}" });
		expect(screen.getByText(/\$\{later\} doesn't resolve/)).toBeInTheDocument();
		expect(screen.queryByRole("alert")).toBeNull();
	});
});

describe("Insert field", () => {
	const open = (user: ReturnType<typeof userEvent.setup>, target: string) =>
		user.click(screen.getByRole("button", { name: `Insert field into ${target}` }));
	const items = () =>
		screen.getAllByRole("menuitem").map((item) => item.textContent ?? "");

	it("completes a half-typed value without rejecting it first", async () => {
		const { stored, user } = setup(labelSheet({ dice: "1d20" }));
		await user.clear(dice());
		await user.type(dice(), "1d20+");

		await open(user, "Dice");
		expect(screen.queryByRole("alert")).toBeNull();
		await user.click(screen.getByRole("menuitem", { name: "hp" }));

		expect(stored()).toEqual({ dice: "1d20+${hp}" });
		expect(dice()).toHaveValue("1d20+${hp}");
		await vi.waitFor(() => expect(dice()).toHaveFocus());
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("inserts at the last cursor position", async () => {
		const { stored, user } = setup(labelSheet({ dice: "1d20", reason: "A  check" }));
		await user.click(reason());
		(reason() as HTMLInputElement).setSelectionRange(2, 2);
		await user.tab();

		await open(user, "Reason");
		await user.click(screen.getByRole("menuitem", { name: "hp" }));

		expect(stored()).toMatchObject({ reason: "A ${hp} check" });
	});

	it.each([
		["a number", "1d20", "1d20+${hp}"],
		["another field", "1d20+${hp}", "1d20+${hp}+${hp}"],
		["a die's d", "1d", "1d${hp}"],
	])("joins a field to %s in Dice", async (_case, before, after) => {
		const { user } = setup(labelSheet({ dice: "1d20" }));
		await user.clear(dice());
		// `{` starts a key name in userEvent, so it is doubled.
		await user.type(dice(), before.replaceAll("{", "{{"));

		await open(user, "Dice");
		await user.click(screen.getByRole("menuitem", { name: "hp" }));

		expect(dice()).toHaveValue(after);
	});

	it("rejects the held value when the menu closes without a pick", async () => {
		const { writes, user } = setup(labelSheet({ dice: "1d20" }));
		await user.clear(dice());
		await user.type(dice(), "1d20+");
		await open(user, "Dice");

		await user.keyboard("{Escape}");

		expect(screen.getByRole("alert")).toHaveTextContent("valid dice expression");
		expect(writes).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(dice()).toHaveFocus());
	});

	it("filters, and leaves textareas out of Dice but only rich text out of Reason", async () => {
		const { user } = setup(labelSheet({ dice: "1d20" }));

		await open(user, "Dice");
		expect(items()).toEqual(["hp"]);
		await user.keyboard("{Escape}");

		await open(user, "Reason");
		const menu = screen.getByRole("menu");
		expect(items()).toEqual(["hp", "bio"]);
		await user.keyboard("bi");
		expect(within(menu).getAllByRole("menuitem")).toHaveLength(1);
	});
});
