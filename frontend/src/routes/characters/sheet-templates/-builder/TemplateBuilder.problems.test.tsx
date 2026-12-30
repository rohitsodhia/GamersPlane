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

const HP = { type: "input", name: "hp" };
// elements.2 is a section holding a duplicated name (errors) and a toggle with
// no target (a warning).
const FAULTY = layout(requiredBlock("name"), requiredBlock("notes"), {
	type: "section",
	content: [{ type: "header", text: "Stats" }, HP, HP, { type: "collapsible-toggle" }],
});
const DUPLICATE = '2 fields here are named "hp". Each needs its own name.';
const NO_TARGET = "This toggle has no collapsible to open.";

function Harness({ initial }: { initial: SheetSchema }) {
	const [schema, setSchema] = useState(initial);
	const history = useBuilderHistory(schema, setSchema);
	return <TemplateBuilder schema={schema} history={history} />;
}

const setup = (initial: SheetSchema = FAULTY) => {
	const user = userEvent.setup();
	const { container } = render(<Harness initial={initial} />);
	const node = (key: string) =>
		container.querySelector(`[data-sheet-node="${key}"]`) as Element;
	const outlines = () => container.querySelector("style")?.textContent ?? "";
	return { user, node, outlines };
};
type User = ReturnType<typeof userEvent.setup>;

const summary = () => screen.queryByRole("region", { name: "Template problems" });
const inSummary = () => within(summary() as HTMLElement);
const details = () => inSummary().getByRole("button", { name: "Details" });
const pane = () => within(screen.getByRole("complementary", { name: "Edit block" }));
const tab = (name: string) => pane().getByRole("tab", { name });
const messages = () =>
	pane()
		.queryByRole("list", { name: "Problems with this block" })
		?.textContent?.trim() ?? "";

describe("layers", () => {
	const tree = () => screen.getByRole("treegrid", { name: "Layers" });
	const row = (name: string) => within(tree()).getByRole("row", { name });
	const toggle = (user: User, name: string, action: "Expand" | "Collapse") =>
		user.click(
			within(row(name)).getByRole("button", { name: new RegExp(`^${action}`) }),
		);

	it("marks each block, and counts on a closed one what it hides", async () => {
		const { user } = setup();
		await user.click(screen.getByRole("button", { name: "Layers" }));
		await waitFor(() => expect(tree()).toBeInTheDocument());

		expect(
			within(tree()).getAllByRole("row", { name: "Text field · hp, 1 error" }),
		).toHaveLength(2);
		expect(row("Collapsible toggle, 1 warning")).toBeInTheDocument();
		expect(row("Section · Stats").querySelector("[data-level]")).toBeNull();

		await toggle(user, "Section · Stats", "Collapse");

		const closed = row("Section · Stats, 3 problems inside");
		expect(closed).toHaveTextContent("3");
		expect(closed.querySelector("[data-level]")).toHaveAttribute("data-level", "error");

		await toggle(user, "Section · Stats, 3 problems inside", "Expand");

		expect(row("Section · Stats")).not.toHaveTextContent("3");
	});
});

describe("edit pane", () => {
	it("lists the selected block's problems, and no other's, on its tabs", async () => {
		const { user, node } = setup(
			layout(requiredBlock("name"), requiredBlock("notes"), {
				type: "template_grid",
				name: "stats",
				items: [{ key: "" }],
				template: [{ type: "input", name: "v" }],
			}),
		);

		await user.click(node("elements.2"));
		for (const name of ["Block", "Settings", "Lists"]) {
			await user.click(tab(name));
			expect(messages()).toBe("Error: Item 1 needs a key.");
		}

		await user.click(node("elements.0.content.0.content.0"));
		expect(messages()).toBe("");
	});

	it("drops a fixed problem everywhere, and brings it back on undo", async () => {
		const { user, node, outlines } = setup();
		const marked = () => outlines().includes('="elements.2.content.1"');
		await user.click(node("elements.2.content.2"));
		expect(messages()).toBe(`Error: ${DUPLICATE}`);
		expect(marked()).toBe(true);

		await user.keyboard("{Delete}");

		expect(inSummary().getByText("1 warning")).toBeInTheDocument();
		expect(marked()).toBe(false);

		await user.keyboard("{Control>}z{/Control}");

		expect(
			inSummary().getByText("2 problems to fix before publishing, and 1 warning"),
		).toBeInTheDocument();
		expect(messages()).toBe(`Error: ${DUPLICATE}`);
		expect(marked()).toBe(true);
	});
});

describe("problem summary", () => {
	it("lists whole-template problems first, as text", async () => {
		const { user } = setup(layout({ type: "collapsible-toggle" }));
		await user.click(details());

		const items = inSummary().getAllByRole("listitem");
		expect(items.map((item) => item.textContent)).toEqual([
			expect.stringContaining("needs a Name field"),
			expect.stringContaining("needs a Notes field"),
			`Warning: Collapsible toggle: ${NO_TARGET}`,
		]);
		expect(within(items[0]).queryByRole("button")).toBeNull();
		expect(within(items[2]).getByRole("button")).toBeInTheDocument();
	});

	it("selects a listed block on Settings, from Layers too, keeping focus and the list", async () => {
		const { user } = setup();
		await user.click(screen.getByRole("button", { name: "Layers" }));
		await user.click(details());
		const item = inSummary().getByRole("button", {
			// jsdom drops the spaces between inline elements when naming.
			name: /^Warning: ?Collapsible toggle: ?This toggle/,
		});

		await user.click(item);

		expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
		expect(messages()).toBe(`Warning: ${NO_TARGET}`);
		expect(item).toHaveFocus();
		expect(details()).toHaveAttribute("aria-expanded", "true");
	});

	it("keeps the pane open on a press on its text", async () => {
		const { user, node } = setup();
		await user.click(node("elements.2.content.1"));

		await user.click(inSummary().getByText(/problems to fix/));

		expect(
			screen.getByRole("complementary", { name: "Edit block" }),
		).toBeInTheDocument();
	});

	it("offers no button for a required name another block holds", () => {
		setup(
			layout({ type: "select", name: "name", values: ["a"] }, requiredBlock("notes")),
		);

		expect(summary()).toBeInTheDocument();
		expect(inSummary().queryByRole("button", { name: /^Add/ })).toBeNull();
	});

	it("leaves a block of an unknown type as text, since the pane can't edit it", async () => {
		const { user } = setup(
			layout(requiredBlock("name"), requiredBlock("notes"), {
				type: "mystery",
				roll: { dice: "nonsense" },
			}),
		);
		await user.click(details());

		expect(inSummary().getByRole("listitem")).toHaveTextContent("mystery: Roll dice");
		expect(within(inSummary().getByRole("listitem")).queryByRole("button")).toBeNull();
	});
});
