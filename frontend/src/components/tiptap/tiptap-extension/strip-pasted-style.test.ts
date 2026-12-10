import { describe, expect, it } from "vitest";
import { stripPastedStyle } from "./strip-pasted-style";

describe("stripPastedStyle", () => {
	it("removes color, background, and font size from foreign HTML", () => {
		const out = stripPastedStyle(
			'<p><span style="color: rgb(240, 240, 240); background-color: #222; font-size: 14px; font-weight: bold">Hi</span></p>',
		);
		expect(out).not.toMatch(/color|font-size/);
		expect(out).toContain("font-weight: bold");
		expect(out).toContain("Hi");
	});

	it("drops a style attribute that ends up empty", () => {
		expect(stripPastedStyle('<span style="color: white">Hi</span>')).toBe(
			"<span>Hi</span>",
		);
	});

	it("leaves the editor's own clipboard HTML alone", () => {
		const html = '<p data-pm-slice="1 1 []"><span style="color: red">Hi</span></p>';
		expect(stripPastedStyle(html)).toBe(html);
	});
});
