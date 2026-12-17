import { Editor, generateHTML, generateJSON, type JSONContent } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { sanitizeHtml } from "#/components/tiptap/sanitize-html";
import {
	isMapSrc,
	MAX_LABEL_LENGTH,
	MAX_PINS,
	normalizePins,
	normalizeZoom,
	readMapElement,
} from "./map";
import { MapNode } from "./map-node-extension";

const extensions = [StarterKit, MapNode];
const SRC = "https://example.com/map.png";

const mapDoc = (attrs: Record<string, unknown>): JSONContent => ({
	type: "doc",
	content: [{ type: "map", attrs }],
});

describe("isMapSrc", () => {
	it.each([
		"https://a.test/m.png",
		"http://a.test/m.png",
		" https://a.test/m.png ",
	])("accepts %j", (value) => expect(isMapSrc(value)).toBe(true));

	it.each([
		"javascript:alert(1)",
		"data:image/png;base64,AAAA",
		"ftp://a.test/m.png",
		"//a.test/m.png",
		"/m.png",
		"",
		null,
		42,
	])("rejects %j", (value) => expect(isMapSrc(value)).toBe(false));
});

describe("normalizeZoom", () => {
	it.each([
		[-5, -5],
		[0, 0],
		[5, 5],
		["3", 3],
	])("keeps %j", (value, expected) => expect(normalizeZoom(value)).toBe(expected));

	it.each([
		-6,
		6,
		1.5,
		"",
		"abc",
		null,
		undefined,
		Number.NaN,
	])("turns %j into null", (value) => expect(normalizeZoom(value)).toBeNull());
});

describe("normalizePins", () => {
	it("keeps good pins and maps v1's other colors to default", () => {
		const pins = normalizePins(
			["red", "amber", "green", "blue", "black", "orange", "gray", "nope"].map(
				(color, i) => ({ x: i, y: 1, label: color, color }),
			),
		);
		expect(pins.map((pin) => pin.color)).toEqual([
			"red",
			"amber",
			"green",
			"default",
			"default",
			"default",
			"default",
			"default",
		]);
	});

	it("drops pins with coordinates that are not finite numbers in 0..100000", () => {
		const base = { label: "a", color: "red" };
		const pins = normalizePins([
			{ ...base, x: 0, y: 100000 },
			{ ...base, x: -1, y: 0 },
			{ ...base, x: 0, y: 100001 },
			{ ...base, x: Number.NaN, y: 0 },
			{ ...base, x: Number.POSITIVE_INFINITY, y: 0 },
			{ ...base, x: "5", y: 0 },
			null,
			"pin",
		]);
		expect(pins).toEqual([{ x: 0, y: 100000, label: "a", color: "red" }]);
	});

	it("trims excess instead of rejecting", () => {
		const many = Array.from({ length: MAX_PINS + 20 }, () => ({
			x: 1,
			y: 1,
			label: "x".repeat(MAX_LABEL_LENGTH + 50),
			color: "red",
		}));
		const pins = normalizePins(many);
		expect(pins).toHaveLength(MAX_PINS);
		expect(pins[0]?.label).toHaveLength(MAX_LABEL_LENGTH);
	});

	it("returns an empty list for anything that is not an array", () => {
		expect(normalizePins({ x: 1 })).toEqual([]);
		expect(normalizePins(undefined)).toEqual([]);
	});
});

describe("map node", () => {
	const attrs = {
		src: SRC,
		zoom: -2,
		pins: [
			{ x: 10, y: 20, label: "Tavern", color: "red" },
			{ x: 30.5, y: 40, label: "", color: "default" },
		],
	};

	it("round-trips through its static HTML", () => {
		const html = generateHTML(mapDoc(attrs), extensions);
		expect(html).toContain(`<a href="${SRC}"`);
		expect(html).toContain('data-zoom="-2"');
		expect(generateJSON(html, extensions).content?.[0]).toEqual({
			type: "map",
			attrs,
		});
	});

	it("omits data-zoom for an automatic zoom and reads it back as null", () => {
		const html = generateHTML(mapDoc({ ...attrs, zoom: null }), extensions);
		expect(html).not.toContain("data-zoom");
		expect(generateJSON(html, extensions).content?.[0]?.attrs?.["zoom"]).toBeNull();
	});

	it("renders labels as text, never as HTML", () => {
		const label = '<img src=x onerror="alert(1)">';
		const html = generateHTML(
			mapDoc({ src: SRC, pins: [{ x: 1, y: 1, label, color: "red" }] }),
			extensions,
		);
		expect(html).not.toContain("<img");
		expect(generateJSON(html, extensions).content?.[0]?.attrs?.["pins"]).toEqual([
			{ x: 1, y: 1, label, color: "red" },
		]);
	});

	it("renders an empty wrapper for a stored bad src", () => {
		const html = generateHTML(mapDoc({ src: "javascript:alert(1)" }), extensions);
		expect(html).not.toContain("javascript");
		expect(html).not.toContain("<a");
	});

	it("does not create the node from HTML with a bad or missing data-src", () => {
		for (const src of [
			'data-src="javascript:alert(1)"',
			'data-src="data:text/html,x"',
			"",
		]) {
			const parsed = generateJSON(`<div data-type="map" ${src}></div>`, extensions);
			expect(parsed.content?.some((n: JSONContent) => n.type === "map")).toBe(false);
		}
	});

	it("normalizes out-of-range values it reads from HTML", () => {
		const html = `<div data-type="map" data-src="${SRC}" data-zoom="9"><ul>
			<li data-x="5" data-y="6" data-color="blue">Keep</li>
			<li data-x="-5" data-y="6" data-color="red">Drop</li>
			<li data-x="" data-y="6">Empty</li></ul></div>`;
		expect(generateJSON(html, extensions).content?.[0]?.attrs).toEqual({
			src: SRC,
			zoom: null,
			pins: [{ x: 5, y: 6, label: "Keep", color: "default" }],
		});
	});

	it("survives sanitizeHtml with its data attributes and link", () => {
		const root = document.createElement("div");
		root.innerHTML = sanitizeHtml(generateHTML(mapDoc(attrs), extensions));
		const slot = root.querySelector('[data-type="map"]');
		expect(slot?.getAttribute("data-src")).toBe(SRC);
		expect(slot?.querySelector("a")?.getAttribute("href")).toBe(SRC);
		expect(readMapElement(slot as Element)).toEqual(attrs);
	});

	it("is not hydrated from a sanitized element with a javascript: src", () => {
		const root = document.createElement("div");
		root.innerHTML = sanitizeHtml(
			'<div data-type="map" data-src="javascript:alert(1)"><a href="javascript:alert(1)">x</a></div>',
		);
		expect(
			readMapElement(root.querySelector('[data-type="map"]') as Element),
		).toBeNull();
	});
});

describe("insertMap", () => {
	it("inserts a normalized map and refuses a bad src", () => {
		const editor = new Editor({ extensions, content: "<p>hi</p>" });
		expect(
			editor.commands.insertMap({
				src: ` ${SRC} `,
				zoom: 9,
				pins: [{ x: 1, y: 1, label: "a", color: "blue" }],
			}),
		).toBe(true);
		expect(editor.commands.insertMap({ src: "javascript:alert(1)" })).toBe(false);
		const maps = editor.getJSON().content?.filter((n) => n.type === "map");
		expect(maps).toEqual([
			{
				type: "map",
				attrs: {
					src: SRC,
					zoom: null,
					pins: [{ x: 1, y: 1, label: "a", color: "default" }],
				},
			},
		]);
		editor.destroy();
	});
});
