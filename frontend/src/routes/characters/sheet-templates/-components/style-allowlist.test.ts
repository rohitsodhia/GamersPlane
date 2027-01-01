import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	prefixClassTokens,
	resolveElementStyles,
	resolveStyles,
	sizeClass,
} from "./style-allowlist";

// `prefixClassTokens` DEV-warns on every dropped token; silence it so the
// test output only shows real failures. Keep a handle for the cardinality test.
let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

const ctx = 'input "score"';

describe("prefixClassTokens", () => {
	it("prefixes every token, including one with no matching rule, and keeps order", () => {
		expect(prefixClassTokens(["stacked", "btn-primary", "headerbar"], ctx)).toEqual([
			"char-sheet--stacked",
			"char-sheet--btn-primary",
			"char-sheet--headerbar",
		]);
		expect(warnSpy).not.toHaveBeenCalled();
	});

	it("splits a whitespace-joined entry and prefixes each token (class_when key)", () => {
		expect(prefixClassTokens(["stacked centered"], ctx)).toEqual([
			"char-sheet--stacked",
			"char-sheet--centered",
		]);
	});

	it("drops tokens outside [a-z0-9_-], warning once per dropped token", () => {
		expect(prefixClassTokens(["Bad a.b x:y", "ok_1", 'foo"bar', "<img>"], ctx)).toEqual(
			["char-sheet--ok_1"],
		);
		expect(warnSpy).toHaveBeenCalledTimes(5);
	});

	it("ignores empty / whitespace-only entries without warning", () => {
		expect(prefixClassTokens(["", "   "], ctx)).toEqual([]);
		expect(warnSpy).not.toHaveBeenCalled();
	});
});

describe("resolveElementStyles — class", () => {
	it("resolves a bundle before prefixing, so a bundle named like a utility wins", () => {
		const bundles = { stacked: { color: "red" } };
		expect(resolveElementStyles("stacked boxed", undefined, bundles, ctx)).toEqual({
			className: "char-sheet--boxed",
			style: { color: "red" },
		});
	});

	it("returns no className when every token is a bundle", () => {
		const { className } = resolveElementStyles(
			"tint",
			undefined,
			{ tint: { color: "red" } },
			ctx,
		);
		expect(className).toBeUndefined();
	});
});

describe("resolveStyles", () => {
	it("drops a disallowed property and a bad value, keeping the valid ones", () => {
		const styles = { display: "none", width: "calc(100% - 1px)", color: "red" };
		expect(resolveStyles(styles as Record<string, string>, ctx)).toEqual({
			color: "red",
		});
	});

	it("raises an absolutely positioned element, and allows no other stacking", () => {
		expect(resolveStyles({ position: "absolute" }, ctx)).toEqual({
			position: "absolute",
			zIndex: "5",
		});
		expect(resolveStyles({ position: "relative" }, ctx)).toEqual({
			position: "relative",
		});
		expect(resolveStyles({ position: "fixed" }, ctx)).toBeUndefined();
	});
});

describe("resolveElementStyles — styles", () => {
	it("lets the element's own styles override its bundle, per property", () => {
		const bundles = { tint: { color: "red", padding: "1px" } };
		expect(resolveElementStyles("tint", { color: "blue" }, bundles, ctx).style).toEqual(
			{
				color: "blue",
				padding: "1px",
			},
		);
	});
});

describe("colors", () => {
	it.each([
		["color", "light-dark(#b5342a, #ff8a75)"],
		["background-color", "light-dark(rgb(1, 2, 3), hsl(120, 50%, 20%))"],
		["border-color", "light-dark(red, blue) rgb(1, 2, 3) #fff"],
	])("accepts %s: %s", (property, value) => {
		expect(Object.values(resolveStyles({ [property]: value }, ctx) ?? {})).toEqual([
			value,
		]);
	});

	it.each([
		["color", "light-dark(red)"],
		["color", "light-dark(red, blue, green)"],
		["color", "light-dark(red, light-dark(red, blue))"],
		["color", "light-dark(red, var(--x))"],
		["color", "light-dark(red, url(https://example.com/a.png))"],
		["color", "light-dark(red, blue) green"],
		["border-color", "red red red red light-dark(red, blue)"],
	])("rejects %s: %s", (property, value) => {
		expect(resolveStyles({ [property]: value }, ctx)).toBeUndefined();
	});
});

describe("background-image", () => {
	it.each([
		["https://example.com/a.png", "https URL, unquoted"],
		['"https://example.com/a.png"', "https URL, double-quoted"],
		["/images/a.png", "same-site relative path"],
	])("accepts url(%s) — %s", (inner) => {
		const value = `url(${inner})`;
		expect(resolveStyles({ "background-image": value }, ctx)).toEqual({
			backgroundImage: value,
		});
	});

	it.each([
		["http://example.com/a.png", "plain http"],
		["javascript:alert(1)", "javascript: scheme"],
		["data:image/png;base64,AAAA", "data: scheme"],
		["//evil.com/x.png", "protocol-relative host"],
		["/\\/evil.com/x.png", "backslash that CSS unescapes to //"],
		["https://example.com/a\\.png", "backslash in an https URL"],
		["https://example.com/a b.png", "whitespace in the URL"],
	])("rejects url(%s) — %s", (inner) => {
		expect(resolveStyles({ "background-image": `url(${inner})` }, ctx)).toBeUndefined();
	});
});

describe("--char-sheet-label-col", () => {
	it.each(["11rem", "7.5em", "120px", "0"])("accepts %s", (value) => {
		expect(resolveStyles({ "--char-sheet-label-col": value }, ctx)).toEqual({
			"--char-sheet-label-col": value,
			"--char-sheet-table-label-col": value,
		});
	});

	it.each(["-1rem", "50%", "auto", "var(--x)", "10vw", "calc(1rem + 2px)"])(
		"rejects %s",
		(value) => {
			expect(resolveStyles({ "--char-sheet-label-col": value }, ctx)).toBeUndefined();
		},
	);
});

describe("sizeClass", () => {
	it("returns undefined without warning when absent", () => {
		expect(sizeClass(undefined, ctx)).toBeUndefined();
		expect(warnSpy).not.toHaveBeenCalled();
	});

	it("drops an unknown value with a warning", () => {
		expect(sizeClass("huge", ctx)).toBeUndefined();
		expect(warnSpy).toHaveBeenCalledTimes(1);
	});
});
