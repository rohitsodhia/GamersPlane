import type { SystemList } from "#/queries/autocomplete";
import type { Expr } from "../-components/formula";
import { printFormula } from "../-components/formula-text";
import { hasLabel, isNumberGroup } from "../-components/group-layout";
import type { NodePath } from "../-components/node-path";
import { sectionKind } from "../-components/section-kind";
import { isNonNegativeLength, validateColumns } from "../-components/style-allowlist";
import type {
	AddButtonPos,
	GridItem,
	ListMarker,
	OrientChildren,
	RollSpec,
	RowLayout,
	SheetElement,
	SheetSize,
	StyleWhen,
} from "../-components/types";
import { parseWholeNumber, wholeNumberSize } from "../-components/whole-number";
import {
	firstLabelIndex,
	hasClassToken,
	isComputed,
	labelPosition,
	namedFieldIndex,
	withClassToken,
} from "./group-field";
import { keyError, nameError, namesInScope } from "./names";
import { getAt, getNode, type Layout, parentOf } from "./paths";
import { type ElementType, rowRemoveButtonPaths } from "./placement";
import type { RequiredName } from "./required";
import { isTextStyles } from "./style-text";
import {
	type OpResult,
	renameField,
	setAllowNegative,
	setAttachLabel,
	setGroupControlName,
	setKey,
	setLabelPosition,
	setLabelText,
	setRichText,
	setRowRemoveButton,
	setValueType,
} from "./tree-ops";

type ElementOf<K extends ElementType> = Extract<SheetElement, { type: K }>;

export type PaletteGroup = "Layout" | "Fields" | "Text" | "Tables and lists";

export type FieldKind =
	"text" | "number" | "boolean" | "enum" | "stringList" | "styles";

export type FieldOption = string | { value: string; label: string };

/**
 * For a pane field that isn't one key on the selected node (a group's label
 * text, say). `write` is a tree op, so the edit is one history step.
 */
export interface VirtualBinding {
	read: (node: SheetElement) => string | boolean | undefined;
	write: (
		layout: Layout,
		path: NodePath,
		value: string | boolean | undefined,
	) => OpResult;
}

export interface FieldDescriptor {
	/** A virtual field's key is only an id; it must be unique among the node's fields. */
	key: string;
	label: string;
	kind: FieldKind;
	virtual?: VirtualBinding;
	/**
	 * Holds a field's saved name: trimmed, and read-only for a required field.
	 */
	savedName?: true;
	/** `enum` only. An object option writes `value` to the JSON and shows `label`. */
	options?: readonly FieldOption[];
	/** `enum` only: options that depend on what's loaded, in place of `options`. */
	dynamicOptions?: (
		node: SheetElement,
		context: FieldContext,
	) => readonly FieldOption[];
	/** `enum` only: what choosing nothing is called. Default "Not set". */
	unsetLabel?: string;
	/** What the renderer assumes when the key is absent; shown, never written. */
	default?: string | number | boolean;
	/** A default that depends on the node or where it sits, in place of `default`. */
	dynamicDefault?: (node: SheetElement, context: FieldContext) => string;
	required?: boolean;
	/** Shown in the pane's collapsed Advanced section instead of the default view. */
	advanced?: true;
	/** A note shown under the field. */
	hint?: string;
	/** An error message for a non-empty value that can't be saved, else `null`. */
	validate?: (value: string | number, layout: Layout, path: NodePath) => string | null;
	/** Reads typed text in place of the kind's own parsing. */
	parse?: (raw: string, node: SheetElement) => Parsed;
	/** A rejected draft is dropped when this changes, though the value may not. */
	draftScope?: (node: SheetElement) => string;
	/** Announced for a few seconds after ticking, when the group has other controls. */
	tickedNotice?: string;
	/** Hide the field for nodes it doesn't apply to (the literal form of `text`, say). */
	visible?: (node: SheetElement, context?: FieldContext) => boolean;
}

/** What typed text reads as: a value to write (`undefined` drops the key) or why not. */
export type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

/** Where the selected node sits, for fields that depend on more than the node. */
export interface FieldContext {
	headerCell: boolean;
	inGroup: boolean;
	/** In a table row, where an unsized input fills its column. */
	inTable: boolean;
	/** Side by side with its siblings, where a group's label goes above. */
	inRow?: boolean;
	/** One above another, where a number beside its label is boxed. */
	inColumn?: boolean;
	/** The system's autocomplete lists; undefined until they've loaded. */
	systemLists?: readonly SystemList[];
}

export interface TemplateContext {
	/** A `name` not yet taken in the scope the new node joins. */
	uniqueName: (base: string) => string;
	/** A `grid_row` key not yet used in the grid the row joins (`row_2`, `row_3`, ...). */
	uniqueRowKey?: () => string;
	/** Id-free copies of the cells of the row a new `grid_row` is added beside, if any. */
	rowCells?: () => SheetElement[] | undefined;
}

/** One way to create an element: a palette entry may preset keys on its type. */
export interface PalettePreset {
	id: string;
	label: string;
	description: string;
	/** Where the entry is listed, when not under its type's `palette` group. */
	group?: PaletteGroup;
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

interface Labeled<T extends string> {
	value: T;
	label: string;
}

const SIZES: readonly Labeled<SheetSize>[] = [
	{ value: "xs", label: "Extra small" },
	{ value: "sm", label: "Small" },
	{ value: "md", label: "Medium" },
	{ value: "lg", label: "Large" },
	{ value: "full", label: "Full width" },
];
const ORIENTS: readonly Labeled<OrientChildren>[] = [
	{ value: "horizontal", label: "Horizontal" },
	{ value: "vertical", label: "Vertical" },
];
const ROW_LAYOUTS: readonly Labeled<RowLayout>[] = [
	{ value: "stack", label: "Stacked" },
	{ value: "row", label: "Side by side" },
	{ value: "table", label: "Table" },
];
const ADD_POSITIONS: readonly Labeled<AddButtonPos>[] = [
	{ value: "top", label: "Above rows" },
	{ value: "bottom", label: "Below rows" },
	{ value: "header", label: "In the header" },
	{ value: "row-end", label: "End of each row" },
];
const LIST_VARIANTS: readonly Labeled<"unordered" | "ordered">[] = [
	{ value: "unordered", label: "Bulleted" },
	{ value: "ordered", label: "Numbered" },
];
const MARKERS: readonly Labeled<ListMarker>[] = [
	{ value: "disc", label: "Bullets" },
	{ value: "circle", label: "Circles" },
	{ value: "square", label: "Squares" },
	{ value: "decimal", label: "1, 2, 3" },
	{ value: "decimal-leading-zero", label: "01, 02, 03" },
	{ value: "lower-alpha", label: "a, b, c" },
	{ value: "upper-alpha", label: "A, B, C" },
	{ value: "lower-roman", label: "i, ii, iii" },
	{ value: "upper-roman", label: "I, II, III" },
	{ value: "none", label: "None" },
];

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
	options: readonly FieldOption[],
	extra: Partial<FieldDescriptor> = {},
): FieldDescriptor => ({ key, label, kind: "enum", options, ...extra });

const CLASS_FIELD = text("class", "CSS classes");
// Not listed in any descriptor's `fields`: it follows `CLASS_FIELD` wherever that is.
const STYLES_FIELD: FieldDescriptor = {
	key: "styles",
	label: "CSS styles",
	kind: "styles",
};
const BASE_COMPLEX = ["styles", "class_when", "style_when"] as const;

// Why `value` can't be the name of the field at `path`, whose name is now `own`.
function savedNameError(
	own: (node: SheetElement) => unknown,
): NonNullable<FieldDescriptor["validate"]> {
	return (value, layout, path) => {
		const name = String(value);
		const invalid = nameError(name);
		if (invalid) return invalid;
		const ref = parentOf(path);
		const node = getNode(layout, path);
		if (!ref || !node || name === own(node)) return null;
		return namesInScope(layout, ref.parentPath, ref.slot).has(name)
			? `"${name}" is already used by another field here.`
			: null;
	};
}

function rowKeyError(
	value: string | number,
	layout: Layout,
	path: NodePath,
): string | null {
	const key = String(value);
	const invalid = keyError(key);
	if (invalid) return invalid;
	const siblings = getAt(layout, path.slice(0, -1));
	const taken =
		Array.isArray(siblings) &&
		(siblings as SheetElement[]).some(
			(row, i) =>
				i !== path[path.length - 1] && row.type === "grid_row" && row.key === key,
		);
	return taken ? `"${key}" is already used by another row.` : null;
}

function parseWholeDefault(raw: string, allowNegative: boolean): Parsed {
	if (raw.trim() === "") return { ok: true, value: undefined };
	const value = parseWholeNumber(raw);
	if (value === undefined || (value < 0 && !allowNegative)) {
		return {
			ok: false,
			error: allowNegative
				? "Default must be a whole number."
				: "Default must be a whole number, 0 or higher.",
		};
	}
	return { ok: true, value };
}

const isWholeInput = (
	node: SheetElement,
): node is ElementOf<"input"> & { value_type: "int" } =>
	node.type === "input" && node.value_type === "int";

const INPUT_DEFAULT_FIELD = text("default", "Default", {
	draftScope: (node) => {
		if (!isWholeInput(node)) return "text";
		return node.allow_negative === true ? "signed" : "int";
	},
	parse: (raw, node) =>
		isWholeInput(node)
			? parseWholeDefault(raw, node.allow_negative === true)
			: { ok: true, value: raw === "" ? undefined : raw },
});

const NAME_FIELD = text("name", "Saved as", {
	required: true,
	advanced: true,
	savedName: true,
	validate: savedNameError((node) => (node as { name?: unknown }).name),
});
const LIVE_FIELD = bool("live", "Editable during play", { advanced: true });
// The API rejects `live` on rich text; one already set stays shown so it can be unticked.
const TEXTAREA_LIVE_FIELD: FieldDescriptor = {
	...LIVE_FIELD,
	visible: (node) =>
		node.type === "textarea" && (node.richtext !== true || node.live === true),
};
const isPlainTextarea = (node: SheetElement) =>
	node.type === "textarea" && node.richtext !== true;
const RICHTEXT_FIELD = bool("richtext", "Rich text", {
	default: false,
	virtual: {
		read: (node) => (node as { richtext?: boolean }).richtext,
		write: (layout, path, value) => setRichText(layout, path, value === true),
	},
});
const ATTACH_LABEL_FIELD = bool("attach_label", "Label targets this field", {
	advanced: true,
	tickedNotice: "Only this field will be targeted",
	visible: (_node, context) => context?.inGroup === true,
	virtual: {
		read: (node) => (node as { attach_label?: boolean }).attach_label,
		write: (layout, path, value) => setAttachLabel(layout, path, value === true),
	},
});
const SIZE_FIELD = choice("size", "Size", SIZES, {
	default: "full",
	dynamicDefault: (node, { inTable }) =>
		isWholeInput(node) && !inTable ? wholeNumberSize(node.maxlength) : "full",
});
// A select with no size renders at its natural width, unlike an input.
const SELECT_SIZE_FIELD = choice("size", "Size", SIZES);

const VALUE_TYPES: readonly Labeled<"text" | "int">[] = [
	{ value: "text", label: "Text" },
	{ value: "int", label: "Whole number" },
];
const VALUE_TYPE_FIELD = choice("value_type", "Type", VALUE_TYPES, {
	default: "text",
	virtual: {
		read: (node) => (node as { value_type?: string }).value_type,
		write: (layout, path, value) => setValueType(layout, path, value === "int"),
	},
});
const ALLOW_NEGATIVE_FIELD = bool("allow_negative", "Allow negative", {
	default: false,
	visible: isWholeInput,
	virtual: {
		read: (node) => (node as { allow_negative?: boolean }).allow_negative,
		write: (layout, path, value) => setAllowNegative(layout, path, value === true),
	},
});

const storedListKey = (node: SheetElement) =>
	(node as { autocomplete?: unknown }).autocomplete;

const AUTOCOMPLETE_FIELD = choice("autocomplete", "Suggestions", [], {
	unsetLabel: "None",
	hint: "Players can still type anything.",
	visible: (node, context) =>
		!isWholeInput(node) &&
		(storedListKey(node) !== undefined || (context?.systemLists?.length ?? 0) > 0),
	dynamicOptions: (node, { systemLists }) => {
		const options = (systemLists ?? []).map(({ key, label }) => ({
			value: key,
			label,
		}));
		const stored = storedListKey(node);
		if (typeof stored !== "string" || options.some(({ value }) => value === stored)) {
			return options;
		}
		// Without the lists there's no telling whether it's missing.
		const label = systemLists === undefined ? stored : `${stored} (missing)`;
		return [...options, { value: stored, label }];
	},
});

const SIGNED_LABEL = "Show + sign";

// A checkbox over `format`, which holds "signed" or nothing the builder writes.
const signedField = (extra: Partial<FieldDescriptor>): FieldDescriptor =>
	bool("format", SIGNED_LABEL, {
		virtual: {
			read: (node) => (node as { format?: string }).format === "signed",
			write: (layout, path, value) =>
				setKey(layout, path, "format", value === true ? "signed" : undefined),
		},
		...extra,
	});

const childAt = (node: SheetElement, index: number): SheetElement | undefined =>
	index < 0 ? undefined : (node as { content?: SheetElement[] }).content?.[index];

const boundName = (group: SheetElement) =>
	(childAt(group, namedFieldIndex(group)) as { name?: string } | undefined)?.name;

const LABEL_POSITIONS: readonly Labeled<"beside" | "above">[] = [
	{ value: "beside", label: "Beside" },
	{ value: "above", label: "Above" },
];

const classOf = (node: SheetElement) => (node as { class?: string }).class;

// Where the renderer's CSS draws the box (see `.group--number`).
function takesNumberBox(node: SheetElement, context?: FieldContext): boolean {
	const cls = classOf(node);
	const styles = (node as { styles?: object }).styles;
	return (
		context?.inColumn === true &&
		hasLabel(node) &&
		isNumberGroup(node) &&
		labelPosition(cls, false) === "beside" &&
		!hasClassToken(cls, "boxed") &&
		!Object.keys(styles ?? {}).some((key) => /^border-(width|style|color)$/.test(key))
	);
}

// The group's label and its control's name are edited from the group, since the
// canvas selects the label and the control only when clicked directly.
const GROUP_FIELDS: readonly FieldDescriptor[] = [
	{
		key: "label_text",
		label: "Label",
		kind: "text",
		required: true,
		visible: (node) => firstLabelIndex(node) >= 0,
		virtual: {
			read: (node) => (childAt(node, firstLabelIndex(node)) as { text?: string })?.text,
			write: (layout, path, value) => renameField(layout, path, String(value ?? "")),
		},
	},
	{
		key: "label_position",
		label: "Label position",
		kind: "enum",
		options: LABEL_POSITIONS,
		dynamicDefault: (node, { inRow }) => (inRow && hasLabel(node) ? "above" : "beside"),
		virtual: {
			// Unset where the class tokens say nothing, so the default shows.
			read: (node) => {
				const cls = (node as { class?: string }).class;
				const position = labelPosition(cls, false);
				return position === labelPosition(cls, true) ? position : undefined;
			},
			write: (layout, path, value) =>
				setLabelPosition(layout, path, value as "above" | "beside" | undefined),
		},
	},
	{
		key: "number_box",
		label: "Box around the number",
		kind: "boolean",
		default: true,
		visible: takesNumberBox,
		virtual: {
			read: (node) => !hasClassToken(classOf(node), "plain"),
			write: (layout, path, value) =>
				setKey(
					layout,
					path,
					"class",
					withClassToken(
						classOf(getNode(layout, path) as SheetElement),
						"plain",
						value === false,
					),
				),
		},
	},
	{
		key: "bound_name",
		label: "Saved as",
		kind: "text",
		required: true,
		advanced: true,
		savedName: true,
		validate: savedNameError(boundName),
		visible: (node) => namedFieldIndex(node) >= 0,
		virtual: {
			read: boundName,
			write: (layout, path, value) =>
				setGroupControlName(
					layout,
					path,
					value === undefined ? undefined : String(value),
				),
		},
	},
	CLASS_FIELD,
];

const ROW_REMOVE_FIELD: FieldDescriptor = {
	key: "row_remove_button",
	label: "Show a remove button on each row",
	kind: "boolean",
	default: false,
	virtual: {
		read: (node) => rowRemoveButtonPaths(node).length > 0,
		write: (layout, path, value) => setRowRemoveButton(layout, path, value === true),
	},
};

export const DESCRIPTORS: { [K in ElementType]: ElementDescriptor<ElementOf<K>> } = {
	section: {
		type: "section",
		label: "Section",
		palette: "Layout",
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
		description: "Pairs a label with a field.",
		palette: "Layout",
		template: () => ({
			type: "group",
			content: [{ type: "label", text: "Label" }],
		}),
		fields: GROUP_FIELDS,
		complexKeys: [...BASE_COMPLEX, "roll"],
	},
	collapsible: {
		type: "collapsible",
		label: "Collapsible",
		description: "A block the reader can fold away.",
		palette: "Layout",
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
		label: "Text field",
		description: "A single-line text box.",
		palette: "Fields",
		template: (ctx) => ({ type: "input", name: ctx.uniqueName("field") }),
		fields: [
			NAME_FIELD,
			VALUE_TYPE_FIELD,
			ALLOW_NEGATIVE_FIELD,
			signedField({ visible: isWholeInput }),
			number("maxlength", "Max length"),
			INPUT_DEFAULT_FIELD,
			AUTOCOMPLETE_FIELD,
			SIZE_FIELD,
			LIVE_FIELD,
			ATTACH_LABEL_FIELD,
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	textarea: {
		type: "textarea",
		label: "Long text",
		description: "A multi-line text box.",
		palette: "Fields",
		template: (ctx) => ({ type: "textarea", name: ctx.uniqueName("textarea") }),
		fields: [
			NAME_FIELD,
			number("rows", "Rows", { visible: isPlainTextarea }),
			number("maxlength", "Max length", { visible: isPlainTextarea }),
			RICHTEXT_FIELD,
			text("default", "Default", { visible: isPlainTextarea }),
			TEXTAREA_LIVE_FIELD,
			ATTACH_LABEL_FIELD,
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	checkbox: {
		type: "checkbox",
		label: "Checkbox",
		description: "A box that is checked or not.",
		palette: "Fields",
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
	select: {
		type: "select",
		label: "Dropdown",
		description: "A list of choices.",
		palette: "Fields",
		template: (ctx) => ({
			type: "select",
			name: ctx.uniqueName("select"),
			values: ["Option 1", "Option 2"],
		}),
		fields: [
			NAME_FIELD,
			{ key: "values", label: "Options", kind: "stringList", required: true },
			text("default", "Default"),
			SELECT_SIZE_FIELD,
			LIVE_FIELD,
			ATTACH_LABEL_FIELD,
			CLASS_FIELD,
		],
		complexKeys: [...BASE_COMPLEX, "values"],
	},
	label: {
		type: "label",
		label: "Label",
		palette: "Text",
		template: () => ({ type: "label", text: "Label" }),
		fields: [
			text("text", "Text", {
				required: true,
				virtual: {
					read: (node) => (node as { text?: string }).text,
					write: (layout, path, value) =>
						setLabelText(layout, path, String(value ?? "")),
				},
			}),
			CLASS_FIELD,
		],
		complexKeys: [...BASE_COMPLEX, "roll"],
	},
	header: {
		type: "header",
		label: "Header",
		palette: "Text",
		template: () => ({ type: "header", text: "Header" }),
		fields: [
			text("text", "Text", { required: true }),
			bool("headerbar", "Header bar", { default: true }),
			bool("margin_content", "Add margins to the content below", {
				default: true,
				visible: (node) => (node as { headerbar?: boolean }).headerbar !== false,
			}),
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	text: {
		type: "text",
		label: "Text",
		palette: "Text",
		template: () => ({ type: "text", text: "Text" }),
		presets: [
			{
				id: "text",
				label: "Text",
				description: "",
				template: () => ({ type: "text", text: "Text" }),
			},
			{
				id: "calculated",
				label: "Calculated field",
				description: "A value worked out from other fields.",
				group: "Fields",
				template: (ctx) => ({
					type: "text",
					name: ctx.uniqueName("calculated"),
					formula: 0,
				}),
			},
		],
		fields: [
			text("text", "Text", { visible: (node) => !isComputed(node) }),
			{ ...NAME_FIELD, visible: isComputed },
			signedField({ visible: isComputed }),
			choice("size", "Size", SIZES, { visible: isComputed }),
			CLASS_FIELD,
		],
		complexKeys: [...BASE_COMPLEX, "formula", "roll"],
	},
	grid: {
		type: "grid",
		label: "Table",
		description: "A grid you fill in cell by cell.",
		palette: "Tables and lists",
		template: (ctx) => ({
			type: "grid",
			name: ctx.uniqueName("grid"),
			content: [
				{ type: "grid_header", content: [{ type: "text", text: "Value", col: 2 }] },
				{
					type: "grid_row",
					key: "row_1",
					content: [
						{ type: "text", text: "Row 1" },
						{ type: "input", name: "value" },
					],
				},
			],
		}),
		fields: [NAME_FIELD, text("row_class", "Row CSS classes"), CLASS_FIELD],
		complexKeys: [...BASE_COMPLEX, "columns"],
	},
	template_grid: {
		type: "template_grid",
		label: "Templated Table",
		description: "Rows made from a list of items, all sharing one layout.",
		palette: "Tables and lists",
		template: (ctx) => ({
			type: "template_grid",
			name: ctx.uniqueName("grid"),
			items: [{ key: "item_1", label: "Item 1" }],
			template: [{ type: "input", name: "value" }],
		}),
		fields: [NAME_FIELD, text("row_class", "Row CSS classes"), CLASS_FIELD],
		complexKeys: [...BASE_COMPLEX, "items", "columns", "label_roll"],
	},
	repeater: {
		type: "repeater",
		label: "Repeating rows",
		palette: "Tables and lists",
		template: (ctx) => ({
			type: "repeater",
			name: ctx.uniqueName("repeater"),
			content: [{ type: "input", name: "field" }],
		}),
		fields: [
			NAME_FIELD,
			ROW_REMOVE_FIELD,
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
	grid_row: {
		type: "grid_row",
		label: "Table row",
		description: "A row of a custom-row table.",
		palette: "Tables and lists",
		template: (ctx) => {
			const key = ctx.uniqueRowKey?.() ?? "row_1";
			const label = `Row ${key.match(/\d+$/)?.[0] ?? 1}`;
			const cells = ctx.rowCells?.() ?? [{ type: "text", text: label }];
			const [first] = cells;
			if (first?.type === "text" && first.formula == null) {
				first.text = label;
			}
			return { type: "grid_row", key, content: cells };
		},
		fields: [
			text("key", "Key", { required: true, validate: rowKeyError }),
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	grid_header: {
		type: "grid_header",
		label: "Header row",
		description: "The header cells over a custom-row table's columns.",
		palette: "Tables and lists",
		template: () => ({ type: "grid_header", content: [] }),
		fields: [CLASS_FIELD],
		complexKeys: BASE_COMPLEX,
	},
	list: {
		type: "list",
		label: "Bulleted list",
		palette: "Tables and lists",
		template: () => ({
			type: "list",
			variant: "unordered",
			content: [{ type: "loop", count: 3, content: [{ type: "text", text: "Item" }] }],
		}),
		fields: [
			choice("variant", "Kind", LIST_VARIANTS, { required: true }),
			choice("marker", "Marker", MARKERS),
			CLASS_FIELD,
		],
		complexKeys: BASE_COMPLEX,
	},
	loop: {
		type: "loop",
		label: "Loop",
		palette: false,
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
		palette: false,
		template: () => ({ type: "button", label: "Add", on_click: { row: "add" } }),
		fields: [text("label", "Label", { required: true }), CLASS_FIELD],
		complexKeys: [...BASE_COMPLEX, "on_click"],
	},
};

export const ELEMENT_TYPES = Object.keys(DESCRIPTORS) as ElementType[];

function descriptorFor(node: SheetElement): ElementDescriptor {
	return DESCRIPTORS[node.type] as ElementDescriptor;
}

const SECTION_KIND_LABELS = { section: "Section", row: "Row", column: "Column" };

/** What a block is called in the builder; a section reads as a Row or Column from its keys. */
export function typeLabel(node: SheetElement): string {
	if (isComputed(node)) return "Calculated field";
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
	return presets.map((preset) => ({
		...preset,
		type,
		group: preset.group ?? group,
	}));
});

// Keep in step with the elements of api/src/app/sheet_templates/default_layout.json;
// required-blocks-parity.test.ts fails when they drift.
const REQUIRED_BLOCKS: Record<RequiredName, SheetElement> = {
	name: {
		type: "section",
		class: "boxed",
		content: [
			{
				type: "group",
				content: [
					{ type: "label", text: "Name" },
					{ type: "input", name: "name" },
				],
			},
		],
	},
	notes: {
		type: "section",
		class: "boxed",
		content: [
			{ type: "header", text: "Notes", headerbar: true },
			{ type: "textarea", name: "notes", richtext: true },
		],
	},
} as Record<RequiredName, SheetElement>;

/** A fresh copy of the top-level section a new template starts with for a required field. */
export const requiredBlock = (key: RequiredName): SheetElement =>
	structuredClone(REQUIRED_BLOCKS[key]);

/** A template grid's `items` in the shape the Items editor handles. */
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

/** A `roll` / `label_roll` in the shape the roll form handles. */
export function isRollValue(value: unknown): value is RollSpec {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as { dice?: unknown }).dice === "string"
	);
}

/** A `style_when` in the shape the Conditional styles editor handles. */
function isStyleRules(value: unknown): value is StyleWhen[] {
	return (
		Array.isArray(value) &&
		value.every(
			(rule) =>
				typeof rule === "object" &&
				rule !== null &&
				!Array.isArray(rule) &&
				printFormula(rule.when) !== null &&
				isTextStyles(rule.styles),
		)
	);
}

/** Whether the renderer reads a node's own conditions. */
export const takesConditions = (node: SheetElement) =>
	node.type !== "grid_row" && node.type !== "grid_header";

const CONDITIONALLY_COMPLEX: Record<
	string,
	(value: unknown, node: SheetElement) => boolean
> = {
	styles: (value) => !isTextStyles(value),
	style_when: (value, node) => !takesConditions(node) || !isStyleRules(value),
	formula: (value) => printFormula(value as Expr) === null,
	roll: (value) => !isRollValue(value),
	label_roll: (value) => !isRollValue(value),
	count: (value) => typeof value !== "number",
	values: (value) =>
		Array.isArray(value) && value.some((option) => typeof option !== "string"),
	// A loop's `items` are free-form objects; only a template grid's are `{key, label}`.
	items: (value, node) => node.type !== "template_grid" || !isGridItemList(value),
	columns: (value) =>
		!Array.isArray(value) || value.some((track) => typeof track !== "string"),
};

/** Keys on `node` that the inspector shows only as "Edit in the Code tab". */
export function complexKeysFor(node: SheetElement): string[] {
	const record = node as unknown as Record<string, unknown>;
	return descriptorFor(node).complexKeys.filter((key) => {
		if (record[key] === undefined) return false;
		return CONDITIONALLY_COMPLEX[key]?.(record[key], node) ?? true;
	});
}

/** Whether the node at `path` is a cell of a table header (where `col` pins it over a column). */
export function isHeaderCell(layout: Layout, path: NodePath): boolean {
	const ref = parentOf(path);
	const parent = ref?.parentPath ? getNode(layout, ref.parentPath) : undefined;
	if (!ref || !parent) return false;
	if (parent.type === "grid_header") return ref.slot === "content";
	return (
		(parent.type === "template_grid" || parent.type === "repeater") &&
		ref.slot === "header"
	);
}

/** Whether the node at `path` renders in a table row, as `InTableContext` has it. */
export function isInTable(layout: Layout, path: NodePath): boolean {
	for (let end = path.length - 2; end >= 2; end -= 2) {
		const node = getNode(layout, path.slice(0, end));
		const slot = path[end];
		if (node?.type === "collapsible") return false;
		if (node?.type === "grid_row") return true;
		if (node?.type === "template_grid" && slot === "template") return true;
		if (node?.type === "repeater" && slot === "content") {
			return (
				node.row_layout === "table" || validateColumns(node.columns, "repeater") != null
			);
		}
	}
	return false;
}

// Not in any descriptor's `fields`: it applies to every type, but only inside a header.
const COL_FIELD: FieldDescriptor = {
	key: "col",
	label: "Column",
	kind: "number",
	hint: "Which column this header cell sits over, counting from 1. Leave empty to follow the cell order.",
	validate: (value) =>
		typeof value === "number" && Number.isInteger(value) && value >= 1
			? null
			: "Column must be a whole number, 1 or higher.",
	visible: (_node, context) => context?.headerCell === true,
};

export function visibleFields(
	node: SheetElement,
	context?: FieldContext,
): FieldDescriptor[] {
	const complex = complexKeysFor(node);
	const fields = descriptorFor(node).fields.flatMap((field) =>
		field === CLASS_FIELD ? [field, STYLES_FIELD] : [field],
	);
	return [...fields, COL_FIELD].filter(
		(field) => !complex.includes(field.key) && (field.visible?.(node, context) ?? true),
	);
}
