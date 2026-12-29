import { render, screen } from "@testing-library/react";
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

const HP = { type: "input", name: "hp" };
const FIRST: NodePath = ["elements", 0];

const header = (style_when?: unknown) => ({
	type: "header",
	text: "Stats",
	style_when,
});
const rule = (when: unknown, styles: object = {}) => ({ when, styles });

/** The inspector over a real document, so edits behave as in the builder. */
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
		<Inspector
			schema={schema}
			selection={selection}
			onSetKey={(key, value) => {
				writes(key, value);
				history.commit(setKey(schema, selection, key, value).schema);
			}}
			onEdit={(run) => history.commit(run().schema)}
		/>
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
	const node = () => getNode(current, selection) as unknown as Record<string, unknown>;
	return { node, writes, user: userEvent.setup() };
}

const list = () => screen.queryByRole("group", { name: "Conditional styles" });
const whenBox = (n = 1) => screen.getByRole("textbox", { name: `When, rule ${n}` });
const stylesBox = (n = 1) =>
	screen.getByRole("textbox", { name: `CSS styles, rule ${n}` });
const press = (user: ReturnType<typeof userEvent.setup>, name: string) =>
	user.click(screen.getByRole("button", { name }));
const menuRefs = () => screen.getAllByRole("menuitem").map((item) => item.textContent);

async function retype(
	user: ReturnType<typeof userEvent.setup>,
	box: HTMLElement,
	text: string,
) {
	await user.clear(box);
	await user.type(box, `${text}{Enter}`);
}

describe("rules", () => {
	it("adds a rule that always applies, until a condition is typed", async () => {
		const { node, user } = setup(layout(header(), HP));

		expect(list()).toBeInTheDocument();
		await press(user, "Add rule");
		expect(node()["style_when"]).toEqual([{ when: true, styles: {} }]);
		expect(whenBox()).toHaveValue("true");
		expect(whenBox()).toHaveAttribute("name", "builder_style_when_0_when");
		expect(stylesBox()).toHaveAttribute("name", "builder_style_when_0_styles");
		expect(screen.getByText("Always applies")).toBeInTheDocument();

		await retype(user, whenBox(), "hp > 1");
		expect(node()["style_when"]).toEqual([rule({ op: ">", args: [{ ref: "hp" }, 1] })]);
		expect(screen.queryByText("Always applies")).not.toBeInTheDocument();
	});

	it("saves typed styles and an emptied box as {}, keeping keys it doesn't know", async () => {
		const { node, user } = setup(
			layout(header([{ when: true, styles: {}, note: "keep" }])),
		);

		await retype(user, stylesBox(), "color:red");
		expect(node()["style_when"]).toEqual([
			{ when: true, styles: { color: "red" }, note: "keep" },
		]);

		await retype(user, stylesBox(), "");
		expect(node()["style_when"]).toEqual([{ when: true, styles: {}, note: "keep" }]);
	});

	it("removes the key with the last rule", async () => {
		const { node, user } = setup(layout(header([rule(true)])));

		await press(user, "Remove rule 1");

		expect(node()).not.toHaveProperty("style_when");
	});

	it("rejects an empty condition and styles that aren't allowed", async () => {
		const { writes, user } = setup(layout(header([rule(true)])));

		await retype(user, whenBox(), "");
		expect(screen.getByRole("alert")).toHaveTextContent("Enter a formula");

		await retype(user, stylesBox(), "z-index: 2");
		expect(screen.getAllByRole("alert")[1]).toHaveTextContent(
			'"z-index" isn\'t allowed.',
		);
		expect(stylesBox()).toHaveAttribute("aria-invalid", "true");
		expect(writes).not.toHaveBeenCalled();
	});

	it("writes nothing when boxes are left saying the same thing", async () => {
		const stored = { args: [{ ref: "hp" }, 1], op: ">" };
		const { writes, user } = setup(
			layout(header([rule(stored, { color: "red" })]), HP),
		);

		await user.click(whenBox());
		await user.tab();
		await retype(user, whenBox(), "hp>1");
		await retype(user, stylesBox(), "color:red");

		expect(writes).not.toHaveBeenCalled();
	});

	it("shows a stored style's problem and leaves it alone on blur", async () => {
		const { writes, user } = setup(layout(header([rule(true, { color: "red-ish" })])));

		expect(screen.getByRole("alert")).toHaveTextContent(
			'"red-ish" isn\'t a valid "color".',
		);
		await user.click(stylesBox());
		await user.tab();

		expect(writes).not.toHaveBeenCalled();
	});

	it("keeps a rejected draft with its rule through a reorder of identical rules", async () => {
		const { user } = setup(layout(header([rule(true), rule(true)])));

		await retype(user, whenBox(1), "1 +");
		await press(user, "Move rule 1 down");

		expect(whenBox(1)).toHaveValue("true");
		expect(whenBox(2)).toHaveValue("1 +");
		expect(screen.getByRole("alert")).toHaveTextContent("Add a value after `+`");
	});

	it("keeps each row in place when a rule is edited to differ from an identical one", async () => {
		const { node, user } = setup(layout(header([rule(true), rule(true)])));
		const first = whenBox(1);

		await retype(user, first, "false");

		expect(whenBox(1)).toBe(first);
		expect(node()["style_when"]).toEqual([rule(false), rule(true)]);
	});
});

describe("condition refs", () => {
	it("offers the element's own field but no long text, and fills in for true", async () => {
		const { node, user } = setup(
			layout({ ...HP, style_when: [rule(true)] }, { type: "textarea", name: "bio" }),
		);

		await press(user, "Insert field into When, rule 1");
		expect(menuRefs()).toEqual(["hp"]);
		await user.click(screen.getByRole("menuitem", { name: "hp" }));

		expect(node()["style_when"]).toEqual([rule({ ref: "hp" })]);
	});

	it("reads a loop's own rules from inside the loop", async () => {
		const loop = {
			type: "loop",
			items: [{ size: 1 }],
			content: [],
			style_when: [
				rule({ op: "==", args: [{ ref: "$index" }, { ref: "$item.size" }] }),
			],
		};
		const { user } = setup(layout(loop, HP));

		expect(screen.queryByText(/doesn't resolve/)).not.toBeInTheDocument();
		await press(user, "Insert field into When, rule 1");

		expect(menuRefs()).toEqual(["$index", "$item.size", "hp"]);
	});

	it("warns about a ref that doesn't resolve from an ordinary element", () => {
		setup(layout(header([rule({ ref: "$index" })])));

		expect(screen.getByText(/^\$index doesn't resolve/)).toBeInTheDocument();
	});
});

describe("Code-tab fallback", () => {
	it.each([
		["isn't a list", { when: true, styles: {} }],
		["has a rule that isn't an object", [rule(true), null]],
		["has a condition text can't express", [rule({ ref: "a-b" })]],
		["has styles the box can't hold", [rule(true, { width: 5 })]],
		["has a rule without styles", [{ when: true }]],
	])("hides the list when style_when %s", (_why, style_when) => {
		setup(layout(header(style_when)));

		expect(list()).not.toBeInTheDocument();
	});

	it.each(["grid_row", "grid_header"])("is not offered on a %s", (type) => {
		setup(
			layout({
				type: "grid",
				name: "g",
				content: [{ type, key: "a", content: [] }],
			}),
			["elements", 0, "content", 0],
		);

		expect(list()).not.toBeInTheDocument();
	});
});
