import { describe, expect, it } from "vitest";
import type { SheetSchema } from "../-components/types";
import { requiredBlock } from "./descriptors";
import {
	collectRequired,
	isRequiredField,
	requiredCounts,
	requiredFieldFor,
	requiredLoss,
} from "./required";
import { renameField } from "./tree-ops";

// Shapes follow api/src/tests/sheet_templates/test_layout_validation.py.
const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as unknown as SheetSchema;
const NAME = { type: "input", name: "name" };
const NOTES = { type: "textarea", name: "notes" };

describe("collectRequired", () => {
	it.each(["section", "group", "list", "collapsible"])(
		"finds fields inside a %s, through nested groups",
		(container) => {
			const found = collectRequired(
				layout({
					type: container,
					content: [NAME, { type: "group", content: [NOTES] }],
				}),
			);

			expect(found.name.matches).toEqual([["elements", 0, "content", 0]]);
			expect(found.notes.matches).toEqual([
				["elements", 0, "content", 1, "content", 0],
			]);
		},
	);

	it.each(["repeater", "grid", "loop"])("ignores fields inside a %s", (container) => {
		const found = collectRequired(
			layout({ type: container, name: "rows", content: [NAME] }, NOTES),
		);

		expect(found.name.matches).toEqual([]);
		expect(found.notes.matches).toHaveLength(1);
	});

	it("reports a same-named element of the wrong type as a conflict, not a match", () => {
		const found = collectRequired(
			layout({ type: "textarea", name: "name" }, { type: "input", name: "notes" }),
		);

		expect(found.name).toEqual({ matches: [], conflicts: [["elements", 0]] });
		expect(found.notes).toEqual({ matches: [], conflicts: [["elements", 1]] });
	});

	it("lists every duplicate", () => {
		const doc = layout(NAME, NAME, NOTES, { type: "section", content: [NOTES] });

		expect(requiredCounts(doc)).toEqual({ name: 2, notes: 2 });
		expect(collectRequired(doc).notes.matches).toEqual([
			["elements", 2],
			["elements", 3, "content", 0],
		]);
	});

	it("copes with an empty layout", () => {
		expect(requiredCounts({})).toEqual({ name: 0, notes: 0 });
	});
});

describe("requiredFieldFor", () => {
	it("resolves a required control directly and through its group, but not a plain field", () => {
		const doc = layout({
			type: "section",
			content: [
				{ type: "group", content: [{ type: "label", text: "Who" }, NAME] },
				{ type: "input", name: "str" },
			],
		});

		expect(requiredFieldFor(doc, ["elements", 0, "content", 0])).toBe("name");
		expect(requiredFieldFor(doc, ["elements", 0, "content", 0, "content", 1])).toBe(
			"name",
		);
		expect(requiredFieldFor(doc, ["elements", 0, "content", 1])).toBeNull();
	});
});

describe("requiredLoss", () => {
	it("names the field that went from present to absent, and only that", () => {
		expect(requiredLoss(layout(NAME, NOTES), layout(NOTES))).toBe(
			"Every template needs a Name field.",
		);
		expect(requiredLoss(layout(NAME, NOTES), layout(NAME))).toBe(
			"Every template needs a Notes field.",
		);
		expect(requiredLoss(layout(NAME), layout(NAME, NAME))).toBeNull();
		expect(requiredLoss(layout(NOTES), layout())).toBe(
			"Every template needs a Notes field.",
		);
		expect(requiredLoss(layout(), layout())).toBeNull();
		expect(
			requiredLoss(layout(NAME, NOTES), layout({ type: "input", name: "nom" }, NOTES)),
		).toBe("Every template needs a Name field.");
	});
});

describe("required scaffold", () => {
	it("builds blocks whose fields satisfy the same rule the API checks", () => {
		const doc = layout(requiredBlock("name"), requiredBlock("notes"));
		const found = collectRequired(doc);

		expect(found.name.matches).toHaveLength(1);
		expect(found.notes.matches).toHaveLength(1);
		expect(found.name.conflicts).toEqual([]);
		expect(found.notes.conflicts).toEqual([]);
	});
});

describe("renameField on a required control", () => {
	it("changes the label but keeps the required name", () => {
		const doc = layout({
			type: "section",
			content: [
				{
					type: "group",
					content: [{ type: "label", text: "Character name" }, NAME],
				},
			],
		});
		const path = ["elements", 0, "content", 0];

		const { schema } = renameField(doc, path, "Hero");

		const group = (
			schema.elements[0] as unknown as { content: { content: unknown[] }[] }
		).content[0];
		expect(group?.content).toEqual([{ type: "label", text: "Hero" }, NAME]);
		expect(isRequiredField(schema, [...path, "content", 1])).toBe(true);
	});
});
