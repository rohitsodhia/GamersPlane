import { sectionKind } from "../-components/section-kind";
import { isNonNegativeLength } from "../-components/style-allowlist";
import type {
	AddButtonPos,
	ComputedFormat,
	GridItem,
	ListMarker,
	OrientChildren,
	RowLayout,
	SheetElement,
	SheetSize,
} from "../-components/types";
import { getNode, type Layout, type NodePath, outerLists, ROOT_SLOT } from "./paths";

export type ElementType = SheetElement["type"];
type ElementOf<K extends ElementType> = Extract<SheetElement, { type: K }>;

export type PaletteGroup = "Layout" | "Fields" | "Text" | "Repeating";

export type FieldKind = "text" | "number" | "boolean" | "enum" | "stringList";

export interface FieldDescriptor {
	key: string;
	label: string;
	kind: FieldKind;
	/** `enum` only. */
	options?: readonly string[];
	/** What the renderer assumes when the key is absent; shown, never written. */
	default?: string | number | boolean;
	required?: boolean;
	/** A note shown under the field. */
	hint?: string;
	/** An error message for a non-empty value the renderer would reject, else `null`. */
	validate?: (value: string | number) => string | null;
	/** Hide the field for nodes it doesn't apply to (the literal form of `text`, say). */
	visible?: (node: SheetElement) => boolean;
}

export interface SlotDescriptor {
	/** The key holding the child array. */
	key: string;
	label: string;
	accepts: (type: ElementType) => boolean;
	/** A slot that exists only in some forms of its element (the two grid forms). */
	available?: (node: SheetElement) => boolean;
}

export interface TemplateContext {
	/** A `name` not yet taken in the scope the new node joins. */
	uniqueName: (base: string) => string;
}

/** One way to create an element: a palette entry may preset keys on its type. */
export interface PalettePreset {
	id: string;
	label: string;
	description: string;
	template: (ctx: TemplateContext) => SheetElement;
}

export interface PaletteEntry extends PalettePreset {
	type: ElementType;
	group: PaletteGroup;
}

export interface ElementDescriptor<T extends SheetElement = SheetElement> {
	type: T["type"];
	label: string;
	/** One line for the palette; the `presets` carry their own. */
	description?: string;
	/** `false`: can't be added from the palette, but still renders, selects, moves, and deletes. */
	palette: PaletteGroup | false;
	/** Several palette entries for one type; without it the type gets one entry made from `template`. */
	presets?: readonly PalettePreset[];
	slots: readonly SlotDescriptor[];
	/** A minimal valid node for insertion. */
	template: (ctx: TemplateContext) => T;
	/** Scalar keys the inspector edits. */
	fields: readonly FieldDescriptor[];
	/** Keys the inspector leaves to the Code tab. */
	complexKeys: readonly string[];
}

// Mirror the renderer's defaults for a section with only one of `width` / `grow` set.
const DEFAULT_SECTION_WIDTH = "15rem";
const DEFAULT_SECTION_GROW = 1;
const SIZING_HINT = "Only used when this block sits inside a Row.";

const SIZES: readonly SheetSize[] = ["xs", "sm", "md", "lg", "full"];
const ORIENTS: readonly OrientChildren[] = ["horizontal", "vertical"];
const ROW_LAYOUTS: readonly RowLayout[] = ["stack", "row"];
const ADD_POSITIONS: readonly AddButtonPos[] = ["top", "bottom", "header", "row-end"];
const FORMATS: readonly ComputedFormat[] = ["signed", "number", "text"];
const MARKERS: readonly ListMarker[] = [
	"disc",
	"circle",
	"square",
	"decimal",
	"decimal-leading-zero",
	"lower-alpha",
	"upper-alpha",
	"lower-roman",
	"upper-roman",
	"none",
];

const isGridOnly = (type: ElementType) => type === "grid_row" || type === "grid_header";
const anyContent = (type: ElementType) => !isGridOnly(type);
// Headers describe a column across every row, so a `label` (which wires to one control) is wrong there.
const headerContent = (type: ElementType) => anyContent(type) && type !== "label";

const isComputed = (node: SheetElement) => node.type === "text" && node.formula != null;
const isCompactGrid = (node: SheetElement) =>
	node.type === "grid" && (node.items != null || node.content == null);

const contentSlot = (label = "Content"): SlotDescriptor => ({
	key: "content",
	label,
	accepts: anyContent,
});

const text = (
	key: string,
	label: string,
	extra: Partial<FieldDescriptor> = {},
): FieldDescriptor => ({
	key,
	label,
	kind: "text",
	...extra,
});
const number = (
	key: string,
	label: string,
	extra: Partial<FieldDescriptor> = {},
): FieldDescriptor => ({
	key,
	label,
	kind: "number",
	...extra,
});
const bool = (
	key: string,
	label: string,
	extra: Partial<FieldDescriptor> = {},
): FieldDescriptor => ({
	key,
	label,
	kind: "boolean",
	...extra,
});
const choice = (
	key: string,
	label: string,
	options: readonly string[],
	extra: Partial<FieldDescriptor> = {},
): FieldDescriptor => ({ key, label, kind: "enum", options, ...extra });

const CLASS_FIELD = text("class", "CSS classes");
const BASE_COMPLEX = ["styles", "class_when", "style_when"] as const;

const NAME_FIELD = text("name", "Name", { required: true });
const LIVE_FIELD = bool("live", "Editable during play");
const ATTACH_LABEL_FIELD = bool("attach_label", "Label targets this field");
const SIZE_FIELD = choice("size", "Size", SIZES, { default: "full" });

export const DESCRIPTORS: { [K in ElementType]: ElementDescriptor<ElementOf<K>> } = {
	section: {
		type: "section",
		label: "Section",
		palette: "Layout",
		slots: [contentSlot()],
		template: () => ({ type: "section", content: [] }),
		presets: [
			{
				id: "section",
				label: "Section",
				description: "Stacks blocks top to bottom.",
				template: () => ({ type: "section", content: [] }),
			},
			{
				id: "row",
				label: "Row",
				description: "Places blocks side by side, wrapping when there isn't room.",
				template: () => ({
					type: "section",
					orient_children: "horizontal",
					content: [],
				}),
			},
			{
				id: "column",
				label: "Column",
				description: "A piece of a row with its own width.",
				template: () => ({
					type: "section",
					width: DEFAULT_SECTION_WIDTH,
					grow: DEFAULT_SECTION_GROW,
					content: [],
				}),
			},
		],
		fields: [
			choice("orient_children", "Direction", ORIENTS, { default: "vertical" }),
			text("width", "Width", {
				default: DEFAULT_SECTION_WIDTH,
				hint: SIZING_HINT,
				validate: (value) =>
					isNonNegativeLength(String(value).trim())
						? null
						: "Width must be a non-negative px, rem, or em length, such as 15rem.",
			}),
			number("grow", "Grow", {
				default: DEFAULT_SECTION_GROW,
				hint: SIZING_HINT,
				validate: (value) =>
					Number(value) >= 0 ? null : "Grow must be a non-negative number.",
			}),
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	group: {
		type: "group",
		label: "Group",
		description: "Wires a label to the field beside it.",
		palette: "Layout",
		slots: [contentSlot()],
		template: (ctx) => ({
			type: "group",
			content: [
				{ type: "label", text: "Label" },
				{ type: "input", name: ctx.uniqueName("field") },
			],
		}),
		fields: [CLASS_FIELD],
		complexKeys: [...BASE_COMPLEX, "roll"],
	},
	collapsible: {
		type: "collapsible",
		label: "Collapsible",
		description: "A block the reader can fold away.",
		palette: "Layout",
		slots: [contentSlot()],
		template: (ctx) => ({
			type: "collapsible",
			name: ctx.uniqueName("collapsible"),
			content: [],
		}),
		fields: [
			NAME_FIELD,
			bool("collapsed", "Start collapsed", { default: false }),
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	"collapsible-toggle": {
		type: "collapsible-toggle",
		label: "Collapsible toggle",
		// The target must name a collapsible in scope, which a template can't know.
		palette: false,
		slots: [],
		template: () => ({ type: "collapsible-toggle", target: "", label: "Toggle" }),
		fields: [
			text("target", "Target collapsible", { required: true }),
			text("label", "Label"),
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	input: {
		type: "input",
		label: "Input",
		palette: "Fields",
		slots: [],
		template: (ctx) => ({ type: "input", name: ctx.uniqueName("field") }),
		fields: [
			NAME_FIELD,
			number("maxlength", "Max length"),
			text("default", "Default"),
			SIZE_FIELD,
			LIVE_FIELD,
			ATTACH_LABEL_FIELD,
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	textarea: {
		type: "textarea",
		label: "Text area",
		palette: "Fields",
		slots: [],
		template: (ctx) => ({ type: "textarea", name: ctx.uniqueName("textarea") }),
		fields: [
			NAME_FIELD,
			number("rows", "Rows"),
			number("maxlength", "Max length"),
			bool("richtext", "Rich text", { default: false }),
			text("default", "Default"),
			LIVE_FIELD,
			ATTACH_LABEL_FIELD,
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	select: {
		type: "select",
		label: "Select",
		palette: "Fields",
		slots: [],
		template: (ctx) => ({
			type: "select",
			name: ctx.uniqueName("select"),
			values: ["Option 1", "Option 2"],
		}),
		fields: [
			NAME_FIELD,
			{ key: "values", label: "Options", kind: "stringList", required: true },
			text("default", "Default"),
			SIZE_FIELD,
			LIVE_FIELD,
			ATTACH_LABEL_FIELD,
			CLASS_FIELD,
		],
		complexKeys: [...BASE_COMPLEX, "values"],
	},
	checkbox: {
		type: "checkbox",
		label: "Checkbox",
		palette: "Fields",
		slots: [],
		template: (ctx) => ({ type: "checkbox", name: ctx.uniqueName("checkbox") }),
		fields: [
			NAME_FIELD,
			bool("default", "Checked by default", { default: false }),
			LIVE_FIELD,
			ATTACH_LABEL_FIELD,
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	label: {
		type: "label",
		label: "Label",
		palette: "Text",
		slots: [],
		template: () => ({ type: "label", text: "Label" }),
		fields: [text("text", "Text", { required: true }), CLASS_FIELD],
		complexKeys: [...BASE_COMPLEX, "roll"],
	},
	header: {
		type: "header",
		label: "Header",
		palette: "Text",
		slots: [],
		template: () => ({ type: "header", text: "Header" }),
		fields: [
			text("text", "Text", { required: true }),
			bool("headerbar", "Header bar", { default: true }),
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	text: {
		type: "text",
		label: "Text",
		// The computed form needs a formula, which is Code-tab work for now.
		palette: "Text",
		slots: [],
		template: () => ({ type: "text", text: "Text" }),
		fields: [
			text("text", "Text", { visible: (node) => !isComputed(node) }),
			text("name", "Name", { required: true, visible: isComputed }),
			choice("format", "Format", FORMATS, { default: "number", visible: isComputed }),
			choice("size", "Size", SIZES, { visible: isComputed }),
			CLASS_FIELD,
		],
		complexKeys: [...BASE_COMPLEX, "formula", "roll"],
	},
	repeater: {
		type: "repeater",
		label: "Repeater",
		palette: "Repeating",
		slots: [
			contentSlot("Row template"),
			{ key: "header", label: "Header", accepts: headerContent },
		],
		template: (ctx) => ({
			type: "repeater",
			name: ctx.uniqueName("repeater"),
			content: [{ type: "input", name: "field" }],
		}),
		fields: [
			NAME_FIELD,
			choice("row_layout", "Row layout", ROW_LAYOUTS, { default: "stack" }),
			text("row_class", "Row CSS classes"),
			text("add_label", "Add button text", { default: "Add" }),
			text("add_class", "Add button CSS classes"),
			choice("add_button_pos", "Add button position", ADD_POSITIONS, {
				default: "bottom",
			}),
			number("min", "Minimum rows", { default: 0 }),
			number("max", "Maximum rows"),
			CLASS_FIELD,
		],
		complexKeys: [...BASE_COMPLEX, "columns"],
	},
	grid: {
		type: "grid",
		label: "Grid",
		palette: "Repeating",
		slots: [
			{
				key: "row",
				label: "Row template",
				accepts: anyContent,
				available: isCompactGrid,
			},
			{
				key: "header",
				label: "Header",
				accepts: headerContent,
				available: isCompactGrid,
			},
			{
				key: "content",
				label: "Rows",
				accepts: isGridOnly,
				available: (node) => !isCompactGrid(node),
			},
		],
		template: (ctx) => ({
			type: "grid",
			name: ctx.uniqueName("grid"),
			items: [{ key: "item_1", label: "Item 1" }],
			row: [{ type: "input", name: "value" }],
		}),
		fields: [NAME_FIELD, text("row_class", "Row CSS classes"), CLASS_FIELD],
		complexKeys: [...BASE_COMPLEX, "items", "columns"],
	},
	grid_row: {
		type: "grid_row",
		label: "Grid row",
		palette: false,
		slots: [contentSlot("Cells")],
		template: () => ({ type: "grid_row", key: "row_1", content: [] }),
		fields: [text("key", "Key", { required: true }), CLASS_FIELD],
		complexKeys: BASE_COMPLEX,
	},
	grid_header: {
		type: "grid_header",
		label: "Grid header",
		palette: false,
		slots: [{ key: "content", label: "Cells", accepts: headerContent }],
		template: () => ({ type: "grid_header", content: [] }),
		fields: [CLASS_FIELD],
		complexKeys: BASE_COMPLEX,
	},
	list: {
		type: "list",
		label: "List",
		palette: "Repeating",
		slots: [contentSlot()],
		template: () => ({
			type: "list",
			variant: "unordered",
			content: [{ type: "loop", count: 3, content: [{ type: "text", text: "Item" }] }],
		}),
		fields: [
			choice("variant", "Kind", ["unordered", "ordered"], { required: true }),
			choice("marker", "Marker", MARKERS),
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	loop: {
		type: "loop",
		label: "Loop",
		palette: "Repeating",
		slots: [contentSlot()],
		template: () => ({ type: "loop", count: 3, content: [] }),
		fields: [
			number("count", "Repeat count", {
				visible: (node) => node.type === "loop" && node.items == null,
			}),
			CLASS_FIELD,
		],
		complexKeys: [...BASE_COMPLEX, "items", "count"],
	},
	button: {
		type: "button",
		label: "Add/remove row button",
		// Only the repeater row action is offered; `set`/`to` needs a formula.
		palette: "Repeating",
		slots: [],
		template: () => ({ type: "button", label: "Add", on_click: { row: "add" } }),
		fields: [text("label", "Label", { required: true }), CLASS_FIELD],
		complexKeys: [...BASE_COMPLEX, "on_click"],
	},
};

export const ELEMENT_TYPES = Object.keys(DESCRIPTORS) as ElementType[];

export function descriptorFor(node: SheetElement): ElementDescriptor {
	return DESCRIPTORS[node.type] as ElementDescriptor;
}

const SECTION_KIND_LABELS = { section: "Section", row: "Row", column: "Column" };

/** What a block is called in the builder; a section reads as a Row or Column from its keys. */
export function typeLabel(node: SheetElement): string {
	if (node.type === "section") return SECTION_KIND_LABELS[sectionKind(node)];
	return descriptorFor(node).label;
}

/** Every way to add an element, in descriptor order. */
export const PALETTE: readonly PaletteEntry[] = ELEMENT_TYPES.flatMap((type) => {
	const descriptor = DESCRIPTORS[type] as ElementDescriptor;
	const group = descriptor.palette;
	if (group === false) return [];
	const presets = descriptor.presets ?? [
		{
			id: type,
			label: descriptor.label,
			description: descriptor.description ?? "",
			template: descriptor.template,
		},
	];
	return presets.map((preset) => ({ ...preset, type, group }));
});

export function slotsOf(node: SheetElement): readonly SlotDescriptor[] {
	return descriptorFor(node).slots.filter((slot) => slot.available?.(node) ?? true);
}

// Insertion only: a sheet that already holds other types at the root still loads and edits.
const ROOT_SLOT_DESCRIPTOR: SlotDescriptor = {
	key: ROOT_SLOT,
	label: "Sheet",
	accepts: (type) => type === "section" || type === "collapsible",
};

/** A compact grid's `items` in the shape the Items editor handles. */
export function isGridItemList(value: unknown): value is GridItem[] {
	return (
		Array.isArray(value) &&
		value.every(
			(item) =>
				typeof item === "object" &&
				item !== null &&
				typeof item.key === "string" &&
				typeof item.label === "string" &&
				(item.id === undefined || typeof item.id === "string"),
		)
	);
}

const CONDITIONALLY_COMPLEX: Record<
	string,
	(value: unknown, node: SheetElement) => boolean
> = {
	count: (value) => typeof value !== "number",
	values: (value) =>
		Array.isArray(value) && value.some((option) => typeof option !== "string"),
	// A loop's `items` are free-form objects; only a grid's are `{key, label}`.
	items: (value, node) => node.type !== "grid" || !isGridItemList(value),
};

/** Keys on `node` that the inspector shows only as "Edit in the Code tab". */
export function complexKeysFor(node: SheetElement): string[] {
	const record = node as unknown as Record<string, unknown>;
	return descriptorFor(node).complexKeys.filter((key) => {
		if (record[key] === undefined) return false;
		return CONDITIONALLY_COMPLEX[key]?.(record[key], node) ?? true;
	});
}

/** The descriptor fields the inspector should show for `node`. */
export function visibleFields(node: SheetElement): FieldDescriptor[] {
	const complex = complexKeysFor(node);
	return descriptorFor(node).fields.filter(
		(field) => !complex.includes(field.key) && (field.visible?.(node) ?? true),
	);
}

export const isRowButton = (node: SheetElement) =>
	node.type === "button" &&
	typeof node.on_click === "object" &&
	node.on_click !== null &&
	"row" in node.on_click;

function insideRepeaterTemplate(layout: Layout, listPath: NodePath): boolean {
	return outerLists(listPath).some(
		(list) =>
			list[list.length - 1] === "content" &&
			getNode(layout, list.slice(0, -1))?.type === "repeater",
	);
}

/** Whether `node` may be placed in `parentPath`'s `slot` (`null`: the sheet root). */
export function canInsert(
	layout: Layout,
	parentPath: NodePath | null,
	slot: string,
	node: SheetElement,
): boolean {
	let slotDescriptor: SlotDescriptor | undefined = ROOT_SLOT_DESCRIPTOR;
	if (parentPath) {
		const parent = getNode(layout, parentPath);
		slotDescriptor =
			parent && slotsOf(parent).find((candidate) => candidate.key === slot);
	} else if (slot !== ROOT_SLOT) {
		slotDescriptor = undefined;
	}
	if (!slotDescriptor?.accepts(node.type)) return false;
	if (isRowButton(node)) {
		return insideRepeaterTemplate(layout, [...(parentPath ?? []), slot]);
	}
	return true;
}
