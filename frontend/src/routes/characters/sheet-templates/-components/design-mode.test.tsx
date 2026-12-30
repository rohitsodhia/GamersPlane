import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DesignCanvas, nodeSelector, parsePathKey } from "./design-canvas";
import { type NodePath, pathKey } from "./node-path";
import { SheetRenderer } from "./SheetRenderer";
import {
	type SheetMode,
	type SheetStore,
	SheetValuesProvider,
	useSheetStore,
} from "./sheet-values";
import type { SheetSchema } from "./types";

beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	// The rich-text Editor in the seed sheet reads both; jsdom has neither.
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const schemaOf = (elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

function renderDesign(
	elements: unknown[],
	{
		selected = null,
		mode = "edit",
	}: { selected?: NodePath | null; mode?: SheetMode } = {},
) {
	const onSelect = vi.fn();
	const view = render(
		<SheetValuesProvider mode={mode}>
			<DesignCanvas selected={selected} onSelect={onSelect}>
				<SheetRenderer schema={schemaOf(elements)} design />
			</DesignCanvas>
		</SheetValuesProvider>,
	);
	return { ...view, onSelect };
}

const nodesAt = (container: HTMLElement, key: string) =>
	container.querySelectorAll(nodeSelector(key));

describe("DesignCanvas problem outlines", () => {
	it("styles errors and warnings apart, and lets selection win on a marked node", () => {
		const { container } = render(
			<DesignCanvas
				selected={["elements", 0]}
				marks={
					new Map([
						["elements.0", "error"],
						["elements.1", "warning"],
					])
				}
				onSelect={() => {}}
			>
				{null}
			</DesignCanvas>,
		);
		const rules = (container.querySelector("style")?.textContent ?? "").split("\n");
		const rulesFor = (key: string) =>
			rules.filter((rule) => rule.startsWith(nodeSelector(key)));

		expect(rulesFor("elements.0")).toEqual([
			expect.stringContaining("dashed var(--gp-red-text)"),
			expect.stringContaining("solid var(--gp-light-blue)"),
		]);
		expect(rulesFor("elements.1")).toEqual([
			expect.stringContaining("dotted var(--gp-warning-text)"),
		]);
	});
});

describe("DesignCanvas selection", () => {
	it("selects a clicked input without focusing or editing it", async () => {
		const user = userEvent.setup();
		const { container, onSelect } = renderDesign([
			{
				type: "section",
				content: [
					{
						type: "group",
						content: [
							{ type: "label", text: "STR" },
							{ type: "input", name: "str" },
						],
					},
				],
			},
		]);
		const input = container.querySelector("input") as HTMLInputElement;

		await user.click(input);
		await user.keyboard("abc");

		expect(onSelect).toHaveBeenCalledWith(["elements", 0, "content", 0, "content", 1]);
		expect(input).not.toHaveFocus();
		expect(input.value).toBe("");
	});

	it("selects a select field without opening it, from the node's own root", async () => {
		const user = userEvent.setup();
		const { container, onSelect } = renderDesign([
			{ type: "select", name: "size", values: ["Small", "Large"] },
		]);

		await user.click(screen.getByRole("button"));

		expect(onSelect).toHaveBeenCalledWith(["elements", 0]);
		expect(screen.queryByRole("listbox")).toBeNull();
		expect(container.querySelector(nodeSelector("elements.0"))?.classList).toContain(
			"react-aria-Select",
		);
	});

	it("selects a checkbox without toggling it", async () => {
		const user = userEvent.setup();
		const { container, onSelect } = renderDesign([
			{ type: "checkbox", name: "inspired" },
		]);

		await user.click(container.querySelector("input") as HTMLInputElement);

		expect(onSelect).toHaveBeenCalledWith(["elements", 0]);
		expect(container.querySelector("input")).not.toBeChecked();
	});

	it("selects the repeater's template cell instead of adding or removing a row", async () => {
		const user = userEvent.setup();
		const { container, onSelect } = renderDesign([
			{
				type: "repeater",
				name: "items",
				content: [
					{ type: "input", name: "qty" },
					{ type: "button", label: "Remove", on_click: { row: "remove" } },
				],
			},
		]);

		await user.click(screen.getByRole("button", { name: "Add" }));
		expect(onSelect).toHaveBeenLastCalledWith(["elements", 0]);
		expect(container.querySelectorAll("input")).toHaveLength(1);

		await user.click(screen.getByRole("button", { name: "Remove row" }));
		expect(onSelect).toHaveBeenLastCalledWith(["elements", 0, "content", 1]);
		expect(container.querySelectorAll("input")).toHaveLength(1);
	});

	it("reports which template grid item's generated label was clicked, but not a template cell", async () => {
		const user = userEvent.setup();
		const { container, onSelect } = renderDesign([
			{
				type: "template_grid",
				name: "stats",
				items: [
					{ key: "str", label: "Strength" },
					{ key: "dex", label: "Dexterity" },
				],
				template: [{ type: "input", name: "v" }],
			},
		]);

		await user.click(screen.getByText("Dexterity"));
		expect(onSelect).toHaveBeenLastCalledWith(["elements", 0], 1);

		await user.click(container.querySelectorAll("input")[0] as HTMLInputElement);
		expect(onSelect).toHaveBeenLastCalledWith(["elements", 0, "template", 0]);
	});

	it("takes controls out of the tab order, including ones added later", async () => {
		const { container } = renderDesign([
			{ type: "input", name: "a" },
			{
				type: "repeater",
				name: "items",
				content: [{ type: "input", name: "qty" }],
			},
		]);
		const controls = () =>
			[...container.querySelectorAll("input, button")] as HTMLElement[];
		expect(controls().length).toBeGreaterThan(1);
		for (const el of controls()) expect(el).toHaveAttribute("tabindex", "-1");

		container
			.querySelector(nodeSelector("elements.1"))
			?.append(
				Object.assign(document.createElement("button"), { textContent: "late" }),
			);
		await vi.waitFor(() => {
			for (const el of controls()) expect(el).toHaveAttribute("tabindex", "-1");
		});
	});

	it("outlines a templated grid once, and a template cell in every row", () => {
		const elements = [
			{
				type: "template_grid",
				name: "stats",
				items: [
					{ key: "str", label: "Strength" },
					{ key: "dex", label: "Dexterity" },
				],
				template: [{ type: "input", name: "v" }],
			},
		];
		const outlined = (selected: NodePath) => {
			const { container, unmount } = renderDesign(elements, { selected });
			const selector = container.querySelector("style")?.textContent?.split(" {")[0];
			const matches = [...container.querySelectorAll(selector ?? "")];
			const nodes = [...nodesAt(container, pathKey(selected))];
			unmount();
			return { matches, nodes };
		};

		const grid = outlined(["elements", 0]);
		expect(grid.nodes.length).toBeGreaterThan(1);
		expect(grid.matches).toEqual([grid.nodes[0]]);

		const cell = outlined(["elements", 0, "template", 0]);
		expect(cell.matches).toHaveLength(2);
		expect(cell.matches).toEqual(cell.nodes);
	});

	it("escapes quotes and backslashes in a selector value", () => {
		expect(nodeSelector('a"b\\c')).toBe('[data-sheet-node="a\\"b\\\\c"]');
	});

	it("round-trips a path through its key", () => {
		const path = ["elements", 0, "content", 12, "header", 3];
		expect(parsePathKey(pathKey(path))).toEqual(path);
	});
});

describe("design-mode rendering", () => {
	it.each(["section", "group", "collapsible"])(
		"renders a selectable placeholder for an empty %s",
		async (type) => {
			const user = userEvent.setup();
			const { container, onSelect } = renderDesign([
				{ type, name: "c", content: [] },
				{ type, name: "d" },
			]);

			expect(screen.getAllByText(`Empty ${type}`)).toHaveLength(2);
			expect(container.querySelectorAll("[data-sheet-node]")).toHaveLength(2);

			await user.click(screen.getAllByText(`Empty ${type}`)[0]);
			expect(onSelect).toHaveBeenCalledWith(["elements", 0]);
		},
	);

	it.each([
		["row", { orient_children: "horizontal" }],
		["column", { width: "12rem" }],
	])(
		"calls an empty section with those keys an empty %s, and only an empty one",
		(label, keys) => {
			renderDesign([
				{ type: "section", ...keys, content: [] },
				{ type: "section", ...keys, content: [{ type: "text", text: "hi" }] },
			]);
			expect(screen.getAllByText(`Empty ${label}`)).toHaveLength(1);
		},
	);

	it("prompts for a field only in a design-mode group with no bound control", () => {
		const elements = [
			{ type: "group", content: [{ type: "label", text: "Bare" }] },
			{
				type: "group",
				content: [
					{ type: "label", text: "Bound" },
					{ type: "input", name: "bound" },
				],
			},
		];
		const renderEmptySlot = vi.fn(({ kind }: { kind?: string }) => (
			<button type="button">{kind}</button>
		));
		const view = (design: boolean) => (
			<SheetValuesProvider mode="edit">
				<SheetRenderer
					schema={schemaOf(elements)}
					design={design}
					renderEmptySlot={renderEmptySlot}
				/>
			</SheetValuesProvider>
		);

		const { unmount } = render(view(true));
		expect(screen.getAllByRole("button", { name: "field" })).toHaveLength(1);
		expect(renderEmptySlot).toHaveBeenCalledWith({
			path: ["elements", 0],
			label: "field",
			kind: "field",
		});
		unmount();

		renderEmptySlot.mockClear();
		render(view(false));
		expect(renderEmptySlot).not.toHaveBeenCalled();
	});

	it("forces a collapsed collapsible open only in design mode", () => {
		const elements = [
			{
				type: "collapsible",
				name: "gm",
				collapsed: true,
				content: [{ type: "text", text: "secret" }],
			},
		];
		const { container } = renderDesign(elements);
		const body = (c: HTMLElement) => c.querySelector("[data-open]");
		expect(body(container)).toHaveAttribute("data-open", "true");

		const plain = render(
			<SheetValuesProvider>
				<SheetRenderer schema={schemaOf(elements)} />
			</SheetValuesProvider>,
		);
		expect(body(plain.container)).toHaveAttribute("data-open", "false");
	});

	it("renders one iteration of a loop that would render none, only in design mode", () => {
		const elements = [
			{ type: "loop", count: 0, content: [{ type: "text", text: "tick" }] },
		];
		renderDesign(elements);
		expect(screen.getAllByText("tick")).toHaveLength(1);

		const plain = render(
			<SheetValuesProvider>
				<SheetRenderer schema={schemaOf(elements)} />
			</SheetValuesProvider>,
		);
		expect(within(plain.container).queryAllByText("tick")).toHaveLength(0);
	});

	it("tags each loop iteration with the loop's path", () => {
		const { container } = renderDesign([
			{ type: "loop", count: 3, content: [{ type: "text", text: "tick" }] },
		]);
		expect(nodesAt(container, "elements.0")).toHaveLength(3);
		expect(nodesAt(container, "elements.0.content.0")).toHaveLength(3);
	});

	it("tags readouts in display mode too", () => {
		const { container } = renderDesign(
			[
				{ type: "input", name: "a" },
				{ type: "select", name: "b", values: ["x"] },
				{ type: "textarea", name: "c" },
				{ type: "checkbox", name: "d" },
			],
			{ mode: "display" },
		);
		for (let i = 0; i < 4; i++) {
			expect(nodesAt(container, `elements.${i}`)).toHaveLength(1);
		}
	});

	it("puts a rollable label's attribute on its wrapper, once", () => {
		const { container } = render(
			<SheetValuesProvider mode="display">
				<SheetRenderer
					design
					schema={schemaOf([
						{ type: "label", text: "Perception", roll: { dice: "1d20" } },
					])}
				/>
			</SheetValuesProvider>,
		);
		const tagged = nodesAt(container, "elements.0");
		expect(tagged).toHaveLength(1);
		expect(tagged[0]).toHaveTextContent("Perception");
	});
});

let store: SheetStore;
function StoreProbe() {
	store = useSheetStore();
	return null;
}

describe("design mode with a changing layout", () => {
	const canvas = (elements: unknown[]) => (
		<SheetValuesProvider mode="edit">
			<SheetRenderer schema={schemaOf(elements)} design />
			<StoreProbe />
		</SheetValuesProvider>
	);

	it("follows a field's default, including its removal", () => {
		const fields = (extra: object) => [
			{ type: "input", name: "a", value_type: "int", ...extra },
			{
				type: "text",
				name: "twice",
				formula: { op: "*", args: [{ ref: "a" }, 2] },
			},
		];
		const { rerender } = render(canvas(fields({ default: 3 })));

		rerender(canvas(fields({ default: 4 })));
		expect(screen.getByRole("textbox")).toHaveValue("4");
		expect(screen.getByText("8")).toBeInTheDocument();

		rerender(canvas(fields({})));
		expect(screen.getByRole("textbox")).toHaveValue("");
		expect(screen.getByText("0")).toBeInTheDocument();
	});

	it("shows a repeater's min rows as min goes up and down", () => {
		const rows = (min: number) => [
			{ type: "repeater", name: "r", min, content: [{ type: "input", name: "f" }] },
		];
		const { rerender } = render(canvas(rows(1)));

		rerender(canvas(rows(3)));
		expect(screen.getAllByRole("textbox")).toHaveLength(3);
		expect(store.get(["r"])).toHaveLength(3);

		rerender(canvas(rows(0)));
		expect(screen.getAllByRole("textbox")).toHaveLength(1);
		expect(store.get(["r"])).toHaveLength(1);
	});
});

describe("roll icon", () => {
	const elements = [
		{ type: "label", text: "Perception", roll: { dice: "1d20" } },
		{
			type: "group",
			content: [{ type: "label", text: "Save" }],
			roll: { dice: "1d20" },
		},
		{
			type: "template_grid",
			name: "stats",
			items: [{ key: "str", label: "Strength" }],
			template: [{ type: "input", name: "mod" }],
			label_roll: { dice: "1d20+${$row.mod}" },
		},
	];
	const icons = (container: HTMLElement) =>
		container.querySelectorAll('span[aria-hidden="true"]:has(> svg)');

	it("marks each rollable block in design mode without becoming a control", async () => {
		const user = userEvent.setup();
		const { container, onSelect } = renderDesign(elements);

		expect(icons(container)).toHaveLength(3);
		expect(screen.queryByRole("button")).toBeNull();
		expect(screen.queryByRole("img")).toBeNull();
		for (const icon of icons(container)) expect(icon).not.toHaveAttribute("tabindex");

		await user.click(icons(container)[0]);
		expect(onSelect).toHaveBeenLastCalledWith(["elements", 0]);
		await user.click(icons(container)[2]);
		expect(onSelect).toHaveBeenLastCalledWith(["elements", 2], 0);
	});

	it("is absent in plain edit mode", () => {
		const { container } = render(
			<SheetValuesProvider mode="edit">
				<SheetRenderer schema={schemaOf(elements)} onRoll={vi.fn()} />
			</SheetValuesProvider>,
		);
		expect(icons(container)).toHaveLength(0);
		expect(screen.queryByRole("button")).toBeNull();
		expect(screen.queryByRole("img")).toBeNull();
	});
});

describe("node paths", () => {
	it("maps every repeater row's cells to the template node", () => {
		const { container } = renderDesign([
			{
				type: "repeater",
				name: "items",
				min: 2,
				header: [{ type: "text", text: "Qty" }],
				content: [{ type: "input", name: "qty" }],
			},
		]);
		expect(nodesAt(container, "elements.0.content.0")).toHaveLength(2);
		expect(nodesAt(container, "elements.0.header.0")).toHaveLength(1);
		expect(nodesAt(container, "elements.0")).toHaveLength(1);
	});

	it("maps a template grid's cells to the template and its label cells to the grid", () => {
		const { container } = renderDesign([
			{
				type: "template_grid",
				name: "stats",
				items: [
					{ key: "str", label: "STR" },
					{ key: "dex", label: "DEX" },
				],
				header: [{ type: "text", text: "Score" }],
				template: [{ type: "input", name: "score" }],
			},
		]);
		expect(nodesAt(container, "elements.0.template.0")).toHaveLength(2);
		expect(nodesAt(container, "elements.0.header.0")).toHaveLength(1);
		const labels = [...nodesAt(container, "elements.0")].filter(
			(el) => el.textContent === "STR" || el.textContent === "DEX",
		);
		expect(labels).toHaveLength(2);
	});

	it("tags a grid's header, rows, and their cells", () => {
		const { container } = renderDesign([
			{
				type: "grid",
				name: "saves",
				content: [
					{ type: "grid_header", content: [{ type: "text", text: "Bonus" }] },
					{
						type: "grid_row",
						key: "fort",
						content: [{ type: "input", name: "fort" }],
					},
				],
			},
		]);
		expect(nodesAt(container, "elements.0.content.0")).toHaveLength(1);
		expect(nodesAt(container, "elements.0.content.0.content.0")).toHaveLength(1);
		expect(nodesAt(container, "elements.0.content.1")).toHaveLength(1);
		expect(nodesAt(container, "elements.0.content.1.content.0")).toHaveLength(1);
	});

	describe("an empty grid row or header", () => {
		const EMPTY_GRID = {
			type: "grid",
			name: "saves",
			content: [
				{ type: "grid_header", content: [] },
				{ type: "grid_row", key: "fort", content: [] },
			],
		};

		it("renders a tagged placeholder in design mode so it can be selected and filled", () => {
			const { container } = renderDesign([EMPTY_GRID]);
			for (const key of ["elements.0.content.0", "elements.0.content.1"]) {
				const target = nodesAt(container, key)[0] as HTMLElement;
				expect(target, key).toBeDefined();
				expect(target.textContent, key).toMatch(/^Empty (header|row)$/);
			}
		});

		it("renders nothing for it outside design mode", () => {
			const { container } = render(
				<SheetValuesProvider mode="edit">
					<SheetRenderer schema={schemaOf([EMPTY_GRID])} />
				</SheetValuesProvider>,
			);
			expect(container.textContent).toBe("");
			expect(container.querySelector("[data-sheet-node]")).toBeNull();
		});
	});
});

const dnd5 = JSON.parse(
	readFileSync(
		resolve(process.cwd(), "..", "cli", "data", "sheet_templates", "dnd5.json"),
		"utf8",
	),
) as SheetSchema;

describe("non-design rendering", () => {
	it("emits no data-sheet-node attribute anywhere", () => {
		const { container } = render(
			<SheetValuesProvider mode="edit">
				<SheetRenderer
					schema={schemaOf([
						{
							type: "section",
							content: [
								{ type: "text", text: "x" },
								{ type: "input", name: "a" },
							],
						},
					])}
				/>
			</SheetValuesProvider>,
		);
		expect(container.querySelector("[data-sheet-node]")).toBeNull();
	});
});

describe("dnd5 seed sheet in design mode", () => {
	it("gives every node an element carrying its path", () => {
		const { container } = renderDesign(dnd5.elements);

		const missing: string[] = [];
		const visit = (list: unknown, path: NodePath) => {
			if (!Array.isArray(list)) return;
			list.forEach((node, i) => {
				const here = [...path, i];
				const key = pathKey(here);
				// A row add/remove button is hidden when the repeater's min/max rules it out.
				const hiddenByDesign = node.type === "button" && node.on_click?.row != null;
				if (!hiddenByDesign && nodesAt(container, key).length === 0) missing.push(key);
				for (const slot of ["content", "header", "template"]) {
					visit(node[slot], [...here, slot]);
				}
			});
		};
		visit(dnd5.elements, ["elements"]);

		expect(missing).toEqual([]);
	});
});
