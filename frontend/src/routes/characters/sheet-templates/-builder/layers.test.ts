import { describe, expect, it } from "vitest";
import type { SheetElement, SheetSchema } from "../-components/types";
import { requiredBlock } from "./descriptors";
import {
	allRows,
	type DropPosition,
	dropDestination,
	invertChange,
	type LayerRow,
	type ListChange,
	layerLabel,
	layerTree,
	pruneKeys,
	rowProblems,
	shiftKeys,
	withAncestors,
} from "./layers";

const layout = (...elements: unknown[]) =>
	({ schema_version: 1, elements }) as SheetSchema;

const outline = (rows: LayerRow[]): unknown[] =>
	rows.map((row) =>
		row.children.length > 0
			? [row.key, row.label, outline(row.children)]
			: [row.key, row.label],
	);

describe("rowProblems", () => {
	const at = (...path: (string | number)[]) => ({
		path,
		level: "error" as const,
		message: path.join("."),
	});
	const found = (elements: unknown[], ...problems: ReturnType<typeof at>[]) =>
		Object.fromEntries(
			[...rowProblems(layerTree(layout(...elements)), problems)].map(
				([key, { own, inside }]) => [
					key,
					[own.map((p) => p.message), inside.map((p) => p.message)],
				],
			),
		);

	it("counts a slot row's blocks as inside it", () => {
		const repeater = {
			type: "repeater",
			name: "gear",
			header: [{ type: "text", text: "Item" }],
			content: [{ type: "input" }],
		};

		expect(found([repeater], at("elements", 0, "content", 0))).toEqual({
			"elements.0": [[], ["elements.0.content.0"]],
			"elements.0.content": [[], ["elements.0.content.0"]],
			"elements.0.content.0": [["elements.0.content.0"], []],
		});
	});

	it("gives a problem with no row of its own to the nearest block", () => {
		const unknown = { type: "mystery", content: [{ type: "input" }] };

		expect(found([unknown], at("elements", 0, "content", 0))).toEqual({
			"elements.0": [["elements.0.content.0"], []],
		});
	});
});

describe("layerTree", () => {
	it("lists a single slot's children directly, and a row per slot when there are two", () => {
		const rows = layerTree(
			layout({
				type: "section",
				content: [
					{
						type: "repeater",
						name: "gear",
						content: [{ type: "input", name: "item" }],
					},
				],
			}),
		);

		expect(outline(rows)).toEqual([
			[
				"elements.0",
				"Section",
				[
					[
						"elements.0.content.0",
						"Repeating rows · gear",
						[
							[
								"elements.0.content.0.content",
								"Row template",
								[["elements.0.content.0.content.0", "Text field · item"]],
							],
							["elements.0.content.0.header", "Header"],
						],
					],
				],
			],
		]);
		const [repeater] = rows[0].children;
		expect(repeater.children.map((row) => [row.kind, row.selectable])).toEqual([
			["slot", false],
			["slot", false],
		]);
	});

	it("skips what it can't read and names an unknown type as written", () => {
		const rows = layerTree(
			layout(
				null,
				"text",
				{ type: 4 },
				{ type: "hologram", content: [{ type: "text", text: "x" }] },
				{ type: "section", content: "nope" },
				{ type: "group", content: [null, { type: "label", text: "Str" }] },
			),
		);

		expect(outline(rows)).toEqual([
			["elements.3", "hologram"],
			["elements.4", "Section"],
			["elements.5", "Group · Str", [["elements.5.content.1", "Label · Str"]]],
		]);
		expect(rows.map((row) => row.selectable)).toEqual([false, true, true]);
		expect(layerTree({})).toEqual([]);
	});

	it("marks a required field and the group that binds it", () => {
		const rows = allRows(
			layerTree(layout(requiredBlock("name"), { type: "input", name: "other" })),
		);

		expect(rows.filter((row) => row.required).map((row) => row.label)).toEqual([
			"Group · Name",
			"Text field · name",
		]);
	});
});

describe("layerLabel", () => {
	it.each([
		[{ type: "header", text: "Stats" }, "Header · Stats"],
		[{ type: "text", name: "mod", text: "Modifier" }, "Text · mod"],
		[{ type: "grid_row", key: "row_2", content: [] }, "Table row · row_2"],
		[
			{
				type: "section",
				content: [
					{ type: "text", text: "intro" },
					{ type: "header", text: "Abilities" },
				],
			},
			"Section · Abilities",
		],
		[
			{
				type: "section",
				content: [{ type: "section", content: [{ type: "header", text: "Deep" }] }],
			},
			"Section",
		],
		[{ type: "text", text: "  " }, "Text"],
	])("labels %j as %s", (node, label) => {
		expect(layerLabel(node as SheetElement)).toBe(label);
	});
});

describe("dropDestination", () => {
	const schema = layout({
		type: "section",
		content: [
			{ type: "repeater", name: "r", content: [{ type: "input", name: "a" }] },
			{ type: "input", name: "b" },
		],
	});
	const rows = allRows(layerTree(schema));
	const at = (key: string, position: DropPosition) =>
		dropDestination(schema, rows.find((row) => row.key === key) as LayerRow, position);
	const section = ["elements", 0];
	const repeater = [...section, "content", 0];

	it("inserts beside a row, at the root too", () => {
		expect(at("elements.0.content.1", "before")).toEqual({
			parentPath: section,
			slot: "content",
			index: 1,
			between: true,
		});
		expect(at("elements.0", "after")).toEqual({
			parentPath: null,
			slot: "elements",
			index: 1,
			between: true,
		});
	});

	it("appends to a container's main slot, or to the slot row dropped on", () => {
		expect(at("elements.0.content.0", "on")).toEqual({
			parentPath: repeater,
			slot: "content",
			index: 1,
			between: false,
		});
		expect(at("elements.0.content.0.header", "on")).toEqual({
			parentPath: repeater,
			slot: "header",
			index: 0,
			between: false,
		});
	});

	it("means nothing on a block with no slot, or beside a slot row", () => {
		expect(at("elements.0.content.1", "on")).toBeNull();
		expect(at("elements.0.content.0.header", "before")).toBeNull();
	});
});

describe("expanded keys", () => {
	const KEYS = new Set([
		"elements.0",
		"elements.1",
		"elements.1.content.0",
		"elements.2",
	]);
	const path = ["elements", 1];

	it.each<[ListChange, string[]]>([
		[
			{ type: "insert", path },
			["elements.0", "elements.2", "elements.2.content.0", "elements.3"],
		],
		[{ type: "remove", path }, ["elements.0", "elements.1"]],
		[
			{ type: "move", path, to: ["elements", 2] },
			["elements.0", "elements.1", "elements.2", "elements.2.content.0"],
		],
	])("follows its blocks through %j", (change, expected) => {
		expect([...shiftKeys(KEYS, change)]).toEqual(expected);
	});

	it("shifts both lists of a move between them, and carries the moved subtree", () => {
		const keys = new Set([
			"elements.0",
			"elements.0.content.0",
			"elements.0.content.0.content.0",
			"elements.0.content.1",
			"elements.1",
			"elements.1.content.0",
		]);

		const next = shiftKeys(keys, {
			type: "move",
			path: ["elements", 0, "content", 0],
			to: ["elements", 1, "content", 0],
		});

		expect([...next].sort()).toEqual([
			"elements.0",
			"elements.0.content.0",
			"elements.1",
			"elements.1.content.0",
			"elements.1.content.0.content.0",
			"elements.1.content.1",
		]);
	});

	it("puts the keys back after a move that shifted its own destination", () => {
		const keys = new Set([
			"elements.0",
			"elements.0.content.0",
			"elements.1",
			"elements.1.content.0",
		]);
		// The second section is at index 0 once the first has left the list.
		const change: ListChange = {
			type: "move",
			path: ["elements", 0],
			to: ["elements", 0, "content", 1],
		};

		const back = shiftKeys(shiftKeys(keys, change), invertChange(change));

		expect([...back].sort()).toEqual([...keys]);
	});

	it("leaves other lists alone", () => {
		const keys = new Set(["elements.0.content.3", "elements.1.content.3"]);

		expect([
			...shiftKeys(keys, {
				type: "remove",
				path: ["elements", 0, "content", 0],
			}),
		]).toEqual(["elements.0.content.2", "elements.1.content.3"]);
	});

	it("drops keys that name no row, and returns the same set when all do", () => {
		const rows = layerTree(layout({ type: "section", content: [] }));
		const kept = new Set(["elements.0"]);

		expect(pruneKeys(kept, rows)).toBe(kept);
		expect([...pruneKeys(new Set(["elements.0", "elements.1"]), rows)]).toEqual([
			"elements.0",
		]);
	});

	it("opens every ancestor and slot row above a node", () => {
		expect([...withAncestors(new Set(), ["elements", 0, "header", 1])]).toEqual([
			"elements.0",
			"elements.0.header",
		]);
	});
});
