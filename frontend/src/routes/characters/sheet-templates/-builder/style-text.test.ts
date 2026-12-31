import { afterEach, describe, expect, it, vi } from "vitest";
import { formatStyles, isTextStyles, parseStyles, stylesProblem } from "./style-text";

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("parseStyles", () => {
	it("reads declarations, ignoring stray semicolons, and lowercases properties", () => {
		expect(parseStyles(" Color : red ;; padding: 0 0.5rem; ")).toEqual({
			ok: true,
			value: { color: "red", padding: "0 0.5rem" },
		});
	});

	it("keeps a repeated property's last value", () => {
		expect(parseStyles("color: red; color: blue")).toEqual({
			ok: true,
			value: { color: "blue" },
		});
	});

	it("gives no object for empty text", () => {
		expect(parseStyles("  ")).toEqual({ ok: true, value: undefined });
	});

	it("doesn't split inside parentheses", () => {
		const url = "url(https://example.com/a;b:c.png)";
		expect(parseStyles(`background-image: ${url}; color: red`)).toEqual({
			ok: true,
			value: { "background-image": url, color: "red" },
		});
	});

	it("reads a light-dark() color back as it was written", () => {
		const styles = { "border-color": "light-dark(#aaa, #555) red", top: "0" };
		expect(parseStyles(formatStyles(styles))).toEqual({ ok: true, value: styles });
	});

	it.each([
		["constructor: red", '"constructor" isn\'t allowed.'],
		["color:", '"color" needs a value.'],
		["bold", '"bold" isn\'t "property: value".'],
		[
			"url(https://example.com/a.png)",
			'"url(https://example.com/a.png)" isn\'t "property: value".',
		],
	])("rejects %s", (text, error) => {
		expect(parseStyles(text)).toEqual({ ok: false, error });
	});

	it("rejects the whole text, naming every bad declaration", () => {
		expect(parseStyles("color: red; top: 1; nope: 2")).toEqual({
			ok: false,
			error: '"1" isn\'t a valid "top". "nope" isn\'t allowed.',
		});
	});

	it("rejects a value that passes the rules but the browser doesn't support", () => {
		vi.stubGlobal("CSS", {
			supports: (_: string, value: string) => value !== "redish",
		});
		expect(parseStyles("color: redish")).toEqual({
			ok: false,
			error: '"redish" isn\'t a valid "color".',
		});
	});

	it.each([
		["font-size", ["0", "1.5rem", "90%"], ["-1px", "2vw", "large"]],
		["font-weight", ["bold", "100", "900"], ["450", "1000", "heavy"]],
		["font-style", ["italic", "oblique"], ["slanted", "oblique 10deg"]],
		["text-align", ["center", "end"], ["middle", "match-parent"]],
	])("limits %s to safe values", (property, good, bad) => {
		for (const value of good) {
			expect(parseStyles(`${property}: ${value}`).ok, value).toBe(true);
		}
		for (const value of bad) {
			expect(parseStyles(`${property}: ${value}`).ok, value).toBe(false);
		}
	});
});

describe("isTextStyles", () => {
	it("accepts an object the text reads back, even with values that aren't allowed", () => {
		const styles = { color: "red-ish", Font: "x", "background-image": "url(a;b)" };
		expect(isTextStyles(styles)).toBe(true);
		expect(formatStyles({ color: "red", top: "0" })).toBe("color: red; top: 0");
	});

	it.each([
		["a non-object", "color: red"],
		["null", null],
		["an array", []],
		["a non-string value", { width: 5 }],
		["a value with a semicolon", { color: "red; top: 0" }],
		["a value with surrounding space", { color: " red" }],
		["a value with a line break", { padding: "0\n0" }],
		["a key with a colon", { "a:b": "c" }],
		[
			"an unclosed parenthesis that would swallow the next",
			{ top: "f(", color: "red" },
		],
	])("rejects %s", (_name, styles) => {
		expect(isTextStyles(styles)).toBe(false);
	});
});

describe("stylesProblem", () => {
	it("names each stored declaration that would have no effect", () => {
		expect(stylesProblem({ color: "red", Color: "red", top: "1" })).toBe(
			'"Color" isn\'t allowed. "1" isn\'t a valid "top".',
		);
		expect(stylesProblem({ color: "red" })).toBeNull();
	});
});
