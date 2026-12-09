import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Expr } from "./formula";
import { resolveWhen } from "./when-styling";

// A formula error — and a malformed `class_when` key — DEV-warns; silence it so only real failures show.
beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

const ctx = "text /1/2";
const from = (values: Record<string, unknown>) => (ref: string) => values[ref];

describe("resolveWhen — nothing to apply", () => {
	it("returns empty class list and bundle when both are undefined", () => {
		expect(resolveWhen(undefined, undefined, from({}), ctx)).toEqual({
			classes: [],
			styleBundle: {},
		});
	});
});

describe("resolveWhen — class_when", () => {
	it("includes a class whose condition is truthy, drops a falsy one", () => {
		const { classes } = resolveWhen(
			{
				on: { ref: "on" },
				off: { ref: "off" },
			},
			undefined,
			from({ on: true, off: false }),
			ctx,
		);
		expect(classes).toEqual(["char-sheet--on"]);
	});

	it("prefixes each token of a multi-token key and drops a malformed one, warning", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const { classes } = resolveWhen(
			{ "stacked centered": true, "Evil.Class": true },
			undefined,
			from({}),
			ctx,
		);
		expect(classes).toEqual(["char-sheet--stacked", "char-sheet--centered"]);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("Evil.Class"));
	});

	it("treats a formula error as falsy, warns with the context, does not throw", () => {
		const bad = { op: "not-an-op", args: [] } as unknown as Expr;
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		expect(resolveWhen({ boom: bad }, undefined, from({}), ctx).classes).toEqual([]);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining(ctx));
	});
});

describe("resolveWhen — style_when", () => {
	it("merges the styles of an entry whose condition is truthy", () => {
		const { styleBundle } = resolveWhen(
			undefined,
			[{ when: { ref: "hurt" }, styles: { color: "red" } }],
			from({ hurt: true }),
			ctx,
		);
		expect(styleBundle).toEqual({ color: "red" });
	});

	it("skips an entry whose condition is falsy", () => {
		const { styleBundle } = resolveWhen(
			undefined,
			[{ when: { ref: "hurt" }, styles: { color: "red" } }],
			from({ hurt: false }),
			ctx,
		);
		expect(styleBundle).toEqual({});
	});

	it("layers multiple active entries, later winning per property", () => {
		const { styleBundle } = resolveWhen(
			undefined,
			[
				{ when: true, styles: { color: "red", padding: "1px" } },
				{ when: true, styles: { color: "blue" } },
			],
			from({}),
			ctx,
		);
		expect(styleBundle).toEqual({ color: "blue", padding: "1px" });
	});
});
