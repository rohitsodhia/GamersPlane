import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SheetSchema } from "../-components/types";
import { Inspector } from "./Inspector";
import { getNode, type NodePath } from "./paths";
import { setKey } from "./tree-ops";
import { useBuilderHistory } from "./use-builder-history";

const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

const calc = (formula: unknown, extra: object = {}) => ({
	type: "text",
	name: "total",
	formula,
	...extra,
});

const HP = { type: "input", name: "hp" };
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
	writes: () => void;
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
					writes();
					history.commit(setKey(schema, selection, key, value).schema);
				}}
				onEdit={(run) => history.commit(run().schema)}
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
	const node = () => getNode(current, selection) as unknown as Record<string, unknown>;
	return { node, writes, user: userEvent.setup() };
}

const formula = () => screen.getByRole("textbox", { name: "Formula" });
const signed = () => screen.getByRole("checkbox", { name: "Show + sign" });
const insertButton = () =>
	screen.getByRole("button", { name: "Insert field into Formula" });
const undo = () => screen.getByRole("button", { name: "Undo" });

async function retype(user: ReturnType<typeof userEvent.setup>, text: string) {
	await user.clear(formula());
	await user.type(formula(), `${text}{Enter}`);
}

describe("formula input", () => {
	it("saves typed text as a tree, in one undo step", async () => {
		const { node, user } = setup(layout(calc(0), HP));
		expect(formula()).toHaveValue("0");

		await retype(user, "hp * 2");
		expect(node()["formula"]).toEqual({ op: "*", args: [{ ref: "hp" }, 2] });

		await user.click(undo());
		expect(node()["formula"]).toBe(0);
		expect(formula()).toHaveValue("0");
	});

	it("leaves the stored tree alone when focused and left unchanged", async () => {
		const stored = { args: [{ ref: "hp" }, 1], op: "+" };
		const { writes, user } = setup(layout(calc(stored), HP));

		await user.click(formula());
		await user.tab();

		expect(writes).not.toHaveBeenCalled();
	});

	it("shows why text can't be read, and doesn't save it", async () => {
		const { node, user } = setup(layout(calc(0), HP));

		await retype(user, "hp +");

		expect(screen.getByRole("alert")).toHaveTextContent("Add a value after `+`");
		expect(formula()).toHaveValue("hp +");
		expect(node()["formula"]).toBe(0);
	});

	it("saves a name that isn't a field, with a warning", async () => {
		const { node, user } = setup(layout(calc(0), HP));

		await retype(user, "prof");

		expect(node()["formula"]).toEqual({ ref: "prof" });
		expect(screen.getByText(/^prof doesn't resolve/)).toBeInTheDocument();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("refuses a formula that depends on itself, naming the path", async () => {
		const bonus = { type: "text", name: "bonus", formula: { ref: "total" } };
		const { node, user } = setup(layout(calc(0), bonus));

		await retype(user, "bonus + 1");

		expect(screen.getByRole("alert")).toHaveTextContent("total → bonus → total");
		expect(node()["formula"]).toBe(0);
	});

	it("shows the error on a stored formula that already depends on itself", () => {
		setup(layout(calc({ ref: "total" })));

		expect(screen.getByRole("alert")).toHaveTextContent("total → total");
	});

	it("reads $row from a table's row template", async () => {
		const { node, user } = setup(
			layout({
				type: "template_grid",
				name: "stats",
				items: [{ key: "str", label: "Str" }],
				template: [{ type: "input", name: "score" }, calc(0)],
			}),
			["elements", 0, "template", 1],
		);

		await retype(user, "$row.score");

		expect(node()["formula"]).toEqual({ ref: "$row.score" });
		expect(screen.queryByText(/doesn't resolve/)).toBeNull();
	});
});

describe("Insert field", () => {
	it("adds a + between a value and the field, in one undo step", async () => {
		const { node, user } = setup(layout(calc(10), HP));

		await user.click(formula());
		await user.click(insertButton());
		await user.click(screen.getByRole("menuitem", { name: "hp" }));

		expect(formula()).toHaveValue("10 + hp");
		expect(node()["formula"]).toEqual({ op: "+", args: [10, { ref: "hp" }] });
		await user.click(undo());
		expect(node()["formula"]).toBe(10);
	});

	it("replaces the 0 a new field starts with", async () => {
		const { node, user } = setup(layout(calc(0), HP));

		await user.click(insertButton());
		await user.click(screen.getByRole("menuitem", { name: "hp" }));

		expect(formula()).toHaveValue("hp");
		expect(node()["formula"]).toEqual({ ref: "hp" });
	});

	it("puts a field inside parentheses as it is", async () => {
		const { node, user } = setup(layout(calc(0), HP));

		await user.clear(formula());
		await user.type(formula(), "floor()");
		await user.type(formula(), "{ArrowLeft}", { skipClick: true });
		await user.click(insertButton());
		await user.click(screen.getByRole("menuitem", { name: "hp" }));

		expect(formula()).toHaveValue("floor(hp)");
		expect(node()["formula"]).toEqual({ op: "floor", args: [{ ref: "hp" }] });
	});

	it("leaves out long text fields and the field itself", async () => {
		const { user } = setup(layout(calc(0), HP, { type: "textarea", name: "bio" }));

		await user.click(insertButton());

		expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
			"hp",
		]);
	});
});

describe("Show + sign", () => {
	it.each([
		["a calculated field", calc(0)],
		["a whole number input", { type: "input", name: "hp", value_type: "int" }],
	])("sets and removes the format of %s", async (_name, element) => {
		const { node, user } = setup(layout(element));

		await user.click(signed());
		expect(node()["format"]).toBe("signed");
		expect(signed()).toBeChecked();

		await user.click(signed());
		expect(node()).not.toHaveProperty("format");
	});

	it("isn't offered on a text input", () => {
		setup(layout(HP));

		expect(screen.queryByRole("checkbox", { name: "Show + sign" })).toBeNull();
	});
});
