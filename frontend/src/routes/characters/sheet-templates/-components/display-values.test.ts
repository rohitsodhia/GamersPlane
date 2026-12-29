import { describe, expect, it } from "vitest";
import { completeDisplayValues } from "./display-values";
import type { Expr } from "./formula";
import type { SheetElement } from "./types";

const ref = (r: string): Expr => ({ ref: r });

describe("completeDisplayValues", () => {
	it("fills a missing default for each control type at the root", () => {
		const elements: SheetElement[] = [
			{ type: "input", id: "i", name: "hp", default: 10 },
			{ type: "select", id: "s", name: "size", values: ["S", "M"], default: "M" },
			{ type: "checkbox", id: "c", name: "inspired", default: true },
			{ type: "textarea", id: "t", name: "notes", default: "hello" },
			{ type: "textarea", id: "r", name: "bio", richtext: true, default: "x" },
		];
		expect(completeDisplayValues(elements, {})).toEqual({
			i: "10",
			s: "M",
			c: true,
			t: "hello",
		});
	});

	it("leaves stored values alone, including an empty string", () => {
		const elements: SheetElement[] = [
			{ type: "input", id: "a", name: "a", default: "d" },
			{ type: "input", id: "b", name: "b", default: "d" },
		];
		expect(completeDisplayValues(elements, { a: "", b: "mine" })).toEqual({
			a: "",
			b: "mine",
		});
	});

	it("fills grid defaults for every row, even rows with nothing stored", () => {
		const elements: SheetElement[] = [
			{
				type: "template_grid",
				id: "g",
				name: "stats",
				items: [
					{ id: "r1", key: "str", label: "Str" },
					{ id: "r2", key: "dex", label: "Dex" },
				],
				template: [{ type: "input", id: "score", name: "score", default: 10 }],
			},
		];
		expect(completeDisplayValues(elements, { g: { r1: { score: "15" } } })).toEqual({
			g: { r1: { score: "15" }, r2: { score: "10" } },
		});
	});

	it("fills repeater defaults only for rows that exist", () => {
		const elements: SheetElement[] = [
			{
				type: "repeater",
				id: "rep",
				name: "items",
				content: [{ type: "input", id: "qty", name: "qty", default: 1 }],
			},
		];
		expect(completeDisplayValues(elements, { rep: [{}, { qty: "3" }] })).toEqual({
			rep: [{ qty: "1" }, { qty: "3" }],
		});
		expect(completeDisplayValues(elements, {})).toEqual({});
	});

	it("computes a grid field from defaults rather than reading a blank score", () => {
		const elements: SheetElement[] = [
			{
				type: "template_grid",
				id: "g",
				name: "stats",
				items: [{ id: "r1", key: "str", label: "Str" }],
				template: [
					{ type: "input", id: "score", name: "score", default: 10 },
					{
						type: "text",
						id: "mod",
						name: "mod",
						formula: {
							op: "floor",
							args: [
								{ op: "/", args: [{ op: "-", args: [ref("$row.score"), 10] }, 2] },
							],
						},
					},
				],
			},
		];
		expect(completeDisplayValues(elements, {})).toEqual({
			g: { r1: { score: "10", mod: 0 } },
		});
	});

	it("resolves a computed field that reads one declared after it", () => {
		const elements: SheetElement[] = [
			{ type: "input", id: "base", name: "base", default: 4 },
			{
				type: "text",
				id: "double",
				name: "double",
				formula: { op: "*", args: [ref("plus"), 2] },
			},
			{
				type: "text",
				id: "plus",
				name: "plus",
				formula: { op: "+", args: [ref("base"), 1] },
			},
		];
		expect(completeDisplayValues(elements, {})).toMatchObject({ plus: 5, double: 10 });
	});

	it("keeps a stored computed value and does not recompute it", () => {
		const elements: SheetElement[] = [
			{ type: "input", id: "base", name: "base", default: 4 },
			{
				type: "text",
				id: "plus",
				name: "plus",
				formula: { op: "+", args: [ref("base"), 1] },
			},
		];
		expect(completeDisplayValues(elements, { plus: 99 })).toMatchObject({ plus: 99 });
	});

	it("leaves a computed field unset when its formula throws", () => {
		const elements: SheetElement[] = [
			{
				type: "text",
				id: "bad",
				name: "bad",
				formula: { op: "floor", args: [] },
			},
			{ type: "input", id: "ok", name: "ok", default: "x" },
		];
		const out = completeDisplayValues(elements, {});
		expect(out).toStrictEqual({ ok: "x" });
	});

	it("leaves computed fields that depend on each other unset", () => {
		const reads = (id: string, other: string, amount: number): SheetElement => ({
			type: "text",
			id,
			name: id,
			formula: { op: "+", args: [ref(other), amount] },
		});
		const elements = [reads("a", "b", 1), reads("b", "a", 1), reads("c", "a", 5)];

		expect(completeDisplayValues(elements, {})).toStrictEqual({ c: 5 });
	});

	it("does not mutate the input document", () => {
		const elements: SheetElement[] = [
			{ type: "input", id: "a", name: "a", default: "d" },
		];
		const values = {};
		completeDisplayValues(elements, values);
		expect(values).toEqual({});
	});
});
