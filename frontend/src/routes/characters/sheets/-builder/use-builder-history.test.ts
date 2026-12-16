import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SheetSchema } from "../-components/types";
import { useBuilderHistory } from "./use-builder-history";

const layout = (...names: string[]) =>
	({
		schema_version: 1,
		elements: names.map((name) => ({ type: "input", name })),
	}) as SheetSchema;

// Mimics the page: the builder's onChange writes the draft, which flows back in as `schema`.
function setup(initial: SheetSchema, limit?: number, seen: SheetSchema[] = []) {
	let rerender: (props: { schema: SheetSchema }) => void = () => {};
	const hook = renderHook(
		({ schema }) =>
			useBuilderHistory(
				schema,
				(next) => {
					seen.push(next);
					rerender({ schema: next });
				},
				limit,
			),
		{ initialProps: { schema: initial } },
	);
	rerender = hook.rerender;
	return hook;
}

describe("useBuilderHistory", () => {
	it("undoes and redoes through several commits, restoring each layout through onChange", () => {
		const seen: SheetSchema[] = [];
		const a = layout("a");
		const b = layout("a", "b");
		const c = layout("a", "b", "c");
		const hook = setup(a, undefined, seen);
		expect(result(hook).canUndo).toBe(false);
		act(() => result(hook).commit(b));
		act(() => result(hook).commit(c));
		expect(result(hook).canUndo).toBe(true);

		act(() => result(hook).undo());
		expect(hook.result.current.canRedo).toBe(true);
		act(() => result(hook).undo());
		act(() => result(hook).redo());
		act(() => result(hook).redo());
		expect(hook.result.current.canRedo).toBe(false);
		expect(hook.result.current.canUndo).toBe(true);
		expect(seen).toEqual([b, c, b, a, b, c]);
	});

	it("clears the redo stack when a new edit follows an undo", () => {
		const hook = setup(layout("a"));
		act(() => result(hook).commit(layout("b")));
		act(() => result(hook).undo());
		act(() => result(hook).commit(layout("c")));
		expect(hook.result.current.canRedo).toBe(false);
	});

	it("ignores a commit that changes nothing", () => {
		const hook = setup(layout("a"));
		act(() => result(hook).commit(layout("a")));
		expect(hook.result.current.canUndo).toBe(false);
	});

	it("resets when the layout changes from outside the builder", () => {
		const hook = setup(layout("a"));
		act(() => result(hook).commit(layout("b")));
		act(() => result(hook).commit(layout("c")));
		act(() => result(hook).undo());
		expect(hook.result.current.canUndo).toBe(true);
		expect(hook.result.current.canRedo).toBe(true);

		hook.rerender({ schema: layout("b", "hand-edited") });
		expect(hook.result.current.canUndo).toBe(false);
		expect(hook.result.current.canRedo).toBe(false);

		act(() => result(hook).undo());
		expect(hook.result.current.canUndo).toBe(false);
	});

	it("starts a fresh history from the edited document after an external change", () => {
		const hook = setup(layout("a"));
		act(() => result(hook).commit(layout("b")));
		hook.rerender({ schema: layout("hand") });
		act(() => result(hook).commit(layout("hand", "more")));
		act(() => result(hook).undo());
		expect(hook.result.current.canUndo).toBe(false);
		expect(hook.result.current.canRedo).toBe(true);
	});

	it("keeps only the most recent entries up to the limit", () => {
		const hook = setup(layout("a"), 2);
		for (const name of ["b", "c", "d"]) act(() => result(hook).commit(layout(name)));
		act(() => result(hook).undo());
		act(() => result(hook).undo());
		expect(hook.result.current.canUndo).toBe(false);
	});
});

function result(hook: ReturnType<typeof setup>) {
	return hook.result.current;
}
