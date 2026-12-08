import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	filterUtilityClasses,
	isAllowedUtilityClass,
	resolveStyles,
	sizeClass,
} from "./style-allowlist";

// `filterUtilityClasses` DEV-warns on every dropped token; silence it so the
// test output only shows real failures. Keep a handle for the cardinality test.
let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

const ctx = 'input "score"';

describe("isAllowedUtilityClass", () => {
	it("accepts a char-sheet-* token, including a BEM double-hyphen suffix", () => {
		expect(isAllowedUtilityClass("char-sheet-field")).toBe(true);
		expect(isAllowedUtilityClass("char-sheet-group--stacked")).toBe(true);
	});

	it("accepts headerbar, the one non-prefixed exception", () => {
		expect(isAllowedUtilityClass("headerbar")).toBe(true);
	});

	it("rejects headerbar with anything appended", () => {
		expect(isAllowedUtilityClass("headerbars")).toBe(false);
	});

	it("rejects uppercase in the suffix (policy: [a-z], not [a-zA-Z])", () => {
		expect(isAllowedUtilityClass("char-sheet-Foo")).toBe(false);
	});

	it("rejects an unrelated app / global class", () => {
		expect(isAllowedUtilityClass("headerbar-wrap")).toBe(false);
		expect(isAllowedUtilityClass("btn-primary")).toBe(false);
	});

	it("rejects a token that only embeds the prefix mid-string", () => {
		expect(isAllowedUtilityClass("x-char-sheet-field")).toBe(false);
	});
});

describe("filterUtilityClasses", () => {
	it("keeps allowed tokens in order and drops the rest", () => {
		expect(
			filterUtilityClasses(["char-sheet-field", "btn-primary", "headerbar"], ctx),
		).toEqual(["char-sheet-field", "headerbar"]);
	});

	it("splits a whitespace-joined entry and checks each token (class_when key)", () => {
		expect(
			filterUtilityClasses(["char-sheet-value--multiline evil-class"], ctx),
		).toEqual(["char-sheet-value--multiline"]);
	});

	it("ignores empty / whitespace-only entries without warning", () => {
		expect(filterUtilityClasses(["", "   "], ctx)).toEqual([]);
		expect(warnSpy).not.toHaveBeenCalled();
	});

	it("warns once per dropped token occurrence", () => {
		filterUtilityClasses(["bad-one bad-two", "char-sheet-ok"], ctx);
		expect(warnSpy).toHaveBeenCalledTimes(2);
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
		});
	});

	it.each([
		"-1rem",
		"50%",
		"auto",
		"var(--x)",
		"10vw",
		"calc(1rem + 2px)",
	])("rejects %s", (value) => {
		expect(resolveStyles({ "--char-sheet-label-col": value }, ctx)).toBeUndefined();
	});
});

describe("sizeClass", () => {
	it.each(["xs", "full"])("maps %s to its class", (size) => {
		expect(sizeClass(size, ctx)).toBe(`char-sheet-size-${size}`);
	});

	it("returns undefined without warning when absent", () => {
		expect(sizeClass(undefined, ctx)).toBeUndefined();
		expect(warnSpy).not.toHaveBeenCalled();
	});

	it("drops an unknown value with a warning", () => {
		expect(sizeClass("huge", ctx)).toBeUndefined();
		expect(warnSpy).toHaveBeenCalledTimes(1);
	});
});
