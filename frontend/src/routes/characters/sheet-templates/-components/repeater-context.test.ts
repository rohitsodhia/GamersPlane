import { describe, expect, it } from "vitest";
import {
	type RepeaterRowActions,
	shouldRenderRowAction,
	templatePlacesRowButton,
} from "./repeater-context";
import type { SheetElement } from "./types";

describe("shouldRenderRowAction", () => {
	const actions = (over: Partial<RepeaterRowActions>): RepeaterRowActions => ({
		addRow: () => {},
		removeRow: () => {},
		canAdd: true,
		canRemove: true,
		isLastRow: true,
		...over,
	});

	it("renders the add button only on the last row", () => {
		expect(shouldRenderRowAction("add", actions({ isLastRow: true }))).toBe(true);
		expect(shouldRenderRowAction("add", actions({ isLastRow: false }))).toBe(false);
	});

	it("hides the add button at max even on the last row", () => {
		expect(
			shouldRenderRowAction("add", actions({ isLastRow: true, canAdd: false })),
		).toBe(false);
	});

	it("renders the remove button on any row unless at min", () => {
		expect(shouldRenderRowAction("remove", actions({ isLastRow: false }))).toBe(true);
		expect(shouldRenderRowAction("remove", actions({ canRemove: false }))).toBe(false);
	});
});

describe("templatePlacesRowButton", () => {
	const addButton: SheetElement = {
		type: "button",
		label: "Add",
		on_click: { row: "add" },
	};
	const removeButton: SheetElement = {
		type: "button",
		label: "×",
		on_click: { row: "remove" },
	};
	const templatePlacesAddButton = (nodes: SheetElement[]) =>
		templatePlacesRowButton(nodes, "add");

	it("finds an add button at the top level of the template", () => {
		expect(templatePlacesAddButton([{ type: "input", name: "x" }, addButton])).toBe(
			true,
		);
	});

	it("finds a remove button inside a template grid's template", () => {
		const template: SheetElement[] = [
			{ type: "template_grid", name: "g", items: [], template: [removeButton] },
		];
		expect(templatePlacesRowButton(template, "remove")).toBe(true);
	});

	it("leaves a nested repeater's buttons to that repeater", () => {
		const template: SheetElement[] = [
			{ type: "repeater", name: "inner", content: [addButton, removeButton] },
		];
		expect(templatePlacesAddButton(template)).toBe(false);
		expect(templatePlacesRowButton(template, "remove")).toBe(false);
	});

	it("finds an add button nested inside a container's content", () => {
		const template: SheetElement[] = [
			{ type: "group", content: [{ type: "input", name: "x" }, addButton] },
		];
		expect(templatePlacesAddButton(template)).toBe(true);
	});

	it("ignores a remove button and a set-value button", () => {
		const template: SheetElement[] = [
			removeButton,
			{ type: "button", label: "Reset", on_click: { set: "harm", to: 0 } },
		];
		expect(templatePlacesAddButton(template)).toBe(false);
		expect(
			templatePlacesAddButton([
				{ type: "input", name: "x" },
				{ type: "group", content: [{ type: "input", name: "y" }] },
			]),
		).toBe(false);
	});

	it("is false for a button with no on_click (the backend doesn't require it)", () => {
		const template = [{ type: "button", label: "Oops" }] as unknown as SheetElement[];
		expect(templatePlacesAddButton(template)).toBe(false);
	});
});
