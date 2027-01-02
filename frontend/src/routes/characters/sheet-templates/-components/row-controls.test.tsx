import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SheetRenderer } from "./SheetRenderer";
import {
	type SheetMode,
	type SheetStore,
	SheetValuesProvider,
	useSheetStore,
} from "./sheet-values";
import type { SheetSchema } from "./types";

let store: SheetStore;
function StoreProbe() {
	store = useSheetStore();
	return null;
}

const qty = { type: "input", id: "q", name: "qty" };
const ownRemove = { type: "button", label: "Drop", on_click: { row: "remove" } };

const repeater = (extra: Record<string, unknown> = {}) => ({
	type: "repeater",
	id: "r",
	name: "items",
	content: [qty],
	...extra,
});

const renderRows = (
	rows: string[],
	{
		element = repeater(),
		mode,
		design = false,
	}: { element?: object; mode?: SheetMode; design?: boolean } = {},
) =>
	render(
		<SheetValuesProvider mode={mode} initialValues={{ r: rows.map((q) => ({ q })) }}>
			<SheetRenderer
				schema={{ schema_version: 1, elements: [element] } as SheetSchema}
				design={design}
			/>
			<StoreProbe />
		</SheetValuesProvider>,
	);

const shown = () =>
	screen.getAllByRole("textbox").map((el) => (el as HTMLInputElement).value);
const button = (name: string) => screen.getByRole("button", { name });
const named = (name: RegExp) => screen.queryAllByRole("button", { name });
const strip = (position: number) =>
	screen.getByRole("group", { name: `Row ${position} controls` });

describe("moving a repeater row", () => {
	it("reorders the stored rows, carries each row's field with it, and announces it", async () => {
		renderRows(["a", "b", "c"]);
		const field = screen.getAllByRole("textbox")[1];

		await userEvent.click(button("Move row 2 up"));

		expect(shown()).toEqual(["b", "a", "c"]);
		expect(store.get(["r"])).toEqual([{ q: "b" }, { q: "a" }, { q: "c" }]);
		expect(screen.getAllByRole("textbox")[0]).toBe(field);
		expect(screen.getByRole("status")).toHaveTextContent("Moved to position 1 of 3");

		await userEvent.type(field, "!");
		expect(store.get(["r", 0, "q"])).toBe("b!");
	});

	it("keeps a row's open collapsible with it", async () => {
		renderRows(["a", "b"], {
			element: repeater({
				content: [
					qty,
					{ type: "collapsible-toggle", label: "Notes", target: "notes" },
					{
						type: "collapsible",
						name: "notes",
						collapsed: true,
						content: [{ type: "text", content: "Hidden" }],
					},
				],
			}),
		});
		const toggle = () => screen.getAllByRole("button", { name: "Notes" });
		await userEvent.click(toggle()[0]);

		await userEvent.click(button("Move row 1 down"));

		expect(toggle().map((t) => t.getAttribute("aria-expanded"))).toEqual([
			"false",
			"true",
		]);
	});

	it("keeps focus on the pressed arrow, then hands it to the other at the end", async () => {
		renderRows(["a", "b", "c"]);

		await userEvent.click(button("Move row 3 up"));
		expect(button("Move row 2 up")).toHaveFocus();

		await userEvent.keyboard("{Enter}");
		expect(shown()).toEqual(["c", "a", "b"]);
		expect(button("Move row 1 down")).toHaveFocus();

		await userEvent.keyboard("{Enter}{Enter}");
		expect(shown()).toEqual(["a", "b", "c"]);
		expect(button("Move row 3 up")).toHaveFocus();
	});

	it("does nothing past the first or last row", async () => {
		renderRows(["a", "b", "c"]);

		expect(button("Move row 1 up")).toHaveAttribute("aria-disabled", "true");
		expect(button("Move row 3 down")).toHaveAttribute("aria-disabled", "true");
		await userEvent.click(button("Move row 1 up"));
		await userEvent.click(button("Move row 3 down"));

		expect(shown()).toEqual(["a", "b", "c"]);
		expect(screen.getByRole("status")).toHaveTextContent("");
	});
});

describe("which row controls are offered", () => {
	it("offers only remove on a lone row, and no strip when that's at min too", () => {
		const { unmount } = renderRows(["a"]);
		expect(named(/Move row/)).toHaveLength(0);
		expect(button("Remove row 1")).toBeInTheDocument();
		unmount();

		renderRows(["a"], { element: repeater({ min: 1 }) });
		expect(screen.queryByRole("group")).toBeNull();
	});

	it("drops remove at min but keeps the arrows", () => {
		renderRows(["a", "b"], { element: repeater({ min: 2 }) });

		expect(named(/Remove row/)).toHaveLength(0);
		expect(named(/Move row/)).toHaveLength(4);
	});

	it("leaves remove to the template's own button", () => {
		renderRows(["a", "b"], { element: repeater({ content: [qty, ownRemove] }) });

		expect(named(/^Remove row \d/)).toHaveLength(0);
		expect(named(/Move row/)).toHaveLength(4);
	});

	it.each<[string, { mode?: SheetMode; design?: boolean; min: number }]>([
		["in display mode", { mode: "display", min: 0 }],
		// The canvas shows `min` rows, and one row at `min` would have no strip anyway.
		["on the builder canvas", { design: true, min: 2 }],
	])("renders none %s", (_, { min, ...options }) => {
		renderRows(["a", "b"], { ...options, element: repeater({ min }) });

		expect(screen.queryByRole("group")).toBeNull();
	});
});

describe("removing a row from its controls", () => {
	it("focuses the next row's remove, then the previous, then the add button", async () => {
		renderRows(["a", "b", "c"]);

		await userEvent.click(button("Remove row 2"));
		expect(shown()).toEqual(["a", "c"]);
		expect(button("Remove row 2")).toHaveFocus();

		await userEvent.click(button("Remove row 2"));
		expect(button("Remove row 1")).toHaveFocus();

		await userEvent.click(button("Remove row 1"));
		expect(button("Add")).toHaveFocus();
	});

	it.each([
		["sits at the row's end", { add_button_pos: "row-end" }],
		[
			"is in the row template",
			{ content: [qty, { type: "button", label: "Add", on_click: { row: "add" } }] },
		],
	])("still offers an add button with no rows left when it %s", async (_, extra) => {
		renderRows(["a"], { element: repeater(extra) });

		await userEvent.click(button("Remove row 1"));

		expect(button("Add")).toHaveFocus();
	});

	it("focuses the add button the template places once min is reached", async () => {
		renderRows(["a", "b"], {
			element: repeater({
				min: 1,
				content: [qty, { type: "button", label: "More", on_click: { row: "add" } }],
			}),
		});

		await userEvent.click(button("Remove row 1"));

		expect(button("More")).toHaveFocus();
	});
});

describe("when the controls show", () => {
	const visible = () =>
		screen
			.getAllByRole("group")
			.filter((g) => g.getAttribute("data-visible") === "true")
			.map((g) => g.getAttribute("aria-label"));
	const expectVisible = (...labels: string[]) =>
		waitFor(() => expect(visible()).toEqual(labels));

	it("follows focus, lets hover win, and falls back to the focused row", async () => {
		const user = userEvent.setup();
		renderRows(["a", "b"]);
		const [first, second] = screen.getAllByRole("textbox");
		await expectVisible();

		await user.click(first);
		await expectVisible("Row 1 controls");
		await user.hover(second);
		await expectVisible("Row 2 controls");
		await user.unhover(second);
		await expectVisible("Row 1 controls");
		expect(named(/^Row \d controls$/)).toHaveLength(0);
	});

	it("shows only the innermost row of nested repeaters", async () => {
		const user = userEvent.setup();
		renderRows(["a", "b"], {
			element: repeater({
				content: [qty, { type: "repeater", id: "s", name: "inner", content: [qty] }],
			}),
		});

		await user.hover(screen.getAllByRole("textbox")[1]);

		await waitFor(() => expect(visible()).toHaveLength(1));
		expect(
			document.querySelector('[data-visible="true"]')?.closest("[data-repeater]"),
		).toBe(screen.getAllByRole("textbox")[1].closest("[data-repeater]"));
	});
});

describe("after a tap", () => {
	const setup = () => {
		const user = userEvent.setup();
		const tap = (target: Element) => user.pointer({ keys: "[TouchA]", target });
		renderRows(["a", "b", "c"]);
		return { user, tap };
	};
	const menu = (position: number) => button(`Row ${position} controls`);
	const strips = () => screen.getAllByRole("group");
	const shownMenus = (...labels: string[]) =>
		waitFor(() =>
			expect(
				named(/^Row \d controls$/)
					.filter((b) => b.getAttribute("data-visible") === "true")
					.map((b) => b.getAttribute("aria-label")),
			).toEqual(labels),
		);

	it("shows only ⋮, including for a tap off the fields, until a tap outside", async () => {
		const { tap } = setup();

		await tap(strip(2).parentElement as HTMLElement);

		await shownMenus("Row 2 controls");
		for (const s of strips()) expect(s).toHaveAttribute("inert");

		await tap(document.body);
		await shownMenus();
	});

	it("opens and closes that row's strip from ⋮", async () => {
		const { tap } = setup();
		await tap(screen.getAllByRole("textbox")[1]);

		await tap(menu(2));
		expect(menu(2)).toHaveAttribute("aria-expanded", "true");
		expect(menu(2)).toHaveAttribute("aria-controls", strip(2).id);
		expect(strip(2)).not.toHaveAttribute("inert");
		expect(strip(1)).toHaveAttribute("inert");

		await tap(menu(2));
		expect(menu(2)).toHaveAttribute("aria-expanded", "false");
		expect(strip(2)).toHaveAttribute("inert");
	});

	it("stays open on the moved row, and closes on a tap on a field", async () => {
		const { tap } = setup();
		await tap(screen.getAllByRole("textbox")[2]);
		await tap(menu(3));

		await tap(button("Move row 3 up"));
		await tap(button("Move row 2 up"));

		expect(shown()).toEqual(["c", "a", "b"]);
		expect(menu(1)).toHaveAttribute("aria-expanded", "true");

		await tap(screen.getAllByRole("textbox")[0]);
		expect(menu(1)).toHaveAttribute("aria-expanded", "false");
	});

	it("closes on Escape, with focus back on ⋮", async () => {
		const { user, tap } = setup();
		await tap(screen.getAllByRole("textbox")[1]);
		await tap(menu(2));
		act(() => button("Move row 2 up").focus());

		await user.keyboard("{Escape}");

		expect(menu(2)).toHaveAttribute("aria-expanded", "false");
		expect(menu(2)).toHaveFocus();
	});

	it("keeps ⋮ through typing, but gives Tab and the mouse the strip", async () => {
		const { user, tap } = setup();
		const [first, second] = screen.getAllByRole("textbox");
		await tap(first);

		await user.keyboard("xy{Enter}");
		await shownMenus("Row 1 controls");

		await user.tab();
		expect(named(/^Row \d controls$/)).toHaveLength(0);
		for (const s of strips()) expect(s).not.toHaveAttribute("inert");

		await tap(first);
		await shownMenus("Row 1 controls");
		await user.hover(second);
		expect(named(/^Row \d controls$/)).toHaveLength(0);
		await waitFor(() => expect(strip(2)).toHaveAttribute("data-visible", "true"));
	});

	it("leaves the next row's strip closed after a removal, with focus on its ⋮", async () => {
		const { tap } = setup();
		await tap(screen.getAllByRole("textbox")[1]);
		await tap(menu(2));

		await tap(button("Remove row 2"));

		expect(shown()).toEqual(["a", "c"]);
		expect(menu(2)).toHaveFocus();
		expect(menu(2)).toHaveAttribute("aria-expanded", "false");
		expect(strip(2)).toHaveAttribute("inert");
	});

	it("shows nothing new until the tap's click, so ⋮ can't receive it", async () => {
		renderRows(["a", "b"]);
		const field = screen.getAllByRole("textbox")[1];
		const touch = { pointerType: "touch" };

		fireEvent.pointerDown(field, touch);
		fireEvent.pointerUp(field, touch);
		fireEvent.focusIn(field);
		await act(async () => {});
		expect(named(/^Row \d controls$/)).toHaveLength(0);

		fireEvent.click(field);
		// Without waiting, which the fallback timer would satisfy.
		expect(named(/^Row \d controls$/)).not.toHaveLength(0);
		await shownMenus("Row 2 controls");
	});
});
