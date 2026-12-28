import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Expr } from "./formula";
import { SheetRenderer } from "./SheetRenderer";
import { type SheetStore, SheetValuesProvider, useSheetStore } from "./sheet-values";
import type { SheetSchema } from "./types";

const computed = (name: string, formula: Expr) => ({
	type: "text",
	id: name,
	name,
	formula,
});

const ref = (name: string): Expr => ({ ref: name });
const add = (a: Expr, b: Expr): Expr => ({ op: "+", args: [a, b] });

function Probe({ onStore }: { onStore: (store: SheetStore) => void }) {
	onStore(useSheetStore());
	return null;
}

function setup(elements: object[]) {
	let store: SheetStore | undefined;
	render(
		<SheetValuesProvider>
			<SheetRenderer schema={{ schema_version: 1, elements } as SheetSchema} />
			<Probe
				onStore={(next) => {
					store = next;
				}}
			/>
		</SheetValuesProvider>,
	);
	return { stored: () => store?.snapshot() ?? {} };
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("a computed field that depends on itself", () => {
	it.each([
		["itself", [computed("total", add(ref("total"), 1))], {}],
		[
			"each other",
			[computed("a", add(ref("b"), 1)), computed("b", add(ref("a"), 1))],
			{},
		],
		[
			"their own row",
			[
				{
					type: "repeater",
					id: "rows",
					name: "rows",
					min: 1,
					content: [computed("x", add(ref("$row.x"), 1))],
				},
			],
			{ rows: [{}] },
		],
	])("isn't written back when fields read %s", (_, elements, expected) => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

		const { stored } = setup(elements);

		expect(stored()).toEqual(expected);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("depends on itself"));
	});

	it("is written again once a branch stops reading itself", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const { stored } = setup([
			{ type: "checkbox", id: "loop", name: "loop" },
			{ type: "input", id: "base", name: "base", value_type: "int", default: 7 },
			computed("out", {
				op: "if",
				args: [ref("loop"), add(ref("out"), 1), ref("base")],
			}),
		]);
		const user = userEvent.setup();

		await user.click(screen.getByRole("checkbox"));
		expect(stored()["out"]).toBe(7);

		await user.click(screen.getByRole("checkbox"));
		await user.type(screen.getByRole("textbox"), "0");
		expect(stored()["out"]).toBe(70);
	});
});

describe("a long chain of computed fields", () => {
	it("follows every keystroke, however quickly they come", async () => {
		const length = 30;
		const totals = Array.from({ length }, (_, i) =>
			computed(`t${i + 1}`, i === 0 ? ref("base") : add(ref(`t${i}`), ref("base"))),
		);
		// Last first, so no single pass over the fields can settle the chain.
		const { stored } = setup([
			...totals.reverse(),
			{ type: "input", id: "base", name: "base", value_type: "int" },
		]);
		const user = userEvent.setup({ delay: null });

		await user.type(screen.getByRole("textbox"), "123456789");
		expect(stored()[`t${length}`]).toBe(123456789 * length);

		await user.clear(screen.getByRole("textbox"));
		await user.type(screen.getByRole("textbox"), "2");
		expect(stored()[`t${length}`]).toBe(2 * length);
	});
});
