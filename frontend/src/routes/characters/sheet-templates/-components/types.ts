import type { Expr } from "./formula";

export type RowLayout = "stack" | "row" | "table";

/**
 * Width token for `input`, `select`, and computed `text`: 2.5rem, 3.75rem,
 * 6.25rem, 12.5rem, or the available space. Sizes the display-mode value too.
 */
export type SheetSize = "xs" | "sm" | "md" | "lg" | "full";

/**
 * Where a repeater's "add" control sits when the row template does NOT place its
 * own add button (`on_click: { "row": "add" }`, which always wins over this).
 * - "top" / "bottom": its own line, before / after the rows
 * - "header": inside the repeater's header region (needs `header` content)
 * - "row-end": trailing the last row's fields, aligned to the row
 */
export type AddButtonPos = "top" | "bottom" | "header" | "row-end";

/**
 * Authored kebab-case so the JSON reads like CSS. `z-index` is absent on
 * purpose: elements sit at a baseline `z-index: 1`, and `position: "absolute"`
 * stamps `z-index: 5` for fields overlaid on a `background-image`.
 */
export type StyleProp =
	| "position"
	| "left"
	| "right"
	| "top"
	| "bottom"
	| "width"
	| "height"
	| "padding"
	| "margin"
	| "background-color"
	| "background-image"
	| "background-size"
	| "background-position"
	| "background-repeat"
	| "border-width"
	| "border-style"
	| "border-color"
	| "border-radius"
	| "color"
	| "font-size"
	| "font-weight"
	| "font-style"
	| "text-align"
	| "--char-sheet-label-col";

/**
 * A named, reusable set of `styles`. Same allowlist and validation as an
 * element's own `styles` — a bundle is *not* arbitrary CSS and defines no real
 * CSS class, selector, pseudo-class, or media query. See `SheetSchema.classes`.
 */
export type StyleBundle = Partial<Record<StyleProp, string>>;

/**
 * One conditional-style rule (an entry of `style_when`): while `when` — a
 * formula (see `formula.ts`) evaluated against the sheet's values — is
 * truthy, `styles` is merged onto the element. Same `StyleProp` allowlist as a
 * static `styles`.
 */
export interface StyleWhen {
	when: Expr;
	styles: StyleBundle;
}

/** Keys every element may carry, regardless of `type`. */
export interface BaseElement {
	/**
	 * Used as the React key; the renderer falls back to the tree path. On
	 * value-bearing nodes it is the server-minted field id (see `layout_ids.py`):
	 * leave it blank on new fields. Publish uses it, not `name`, to tell a renamed
	 * field from one that changed kind.
	 */
	id?: string;
	/**
	 * Author-supplied CSS classes (authored as `class`, not `className`, so the
	 * JSON reads like HTML). The renderer forwards it to the component as
	 * `className`, after `resolveElementStyles` has resolved bundles and
	 * prefixed every remaining token with `char-sheet--`.
	 */
	class?: string;
	/**
	 * Inline CSS overrides. Restricted to `StyleProp` — like `class`, this is
	 * user-authored content reaching the DOM directly, so an unlisted property or
	 * a value that fails its rule is dropped (DEV-warned), never forwarded. See
	 * `style-allowlist.ts`. A `class` token naming a `SheetSchema.classes` bundle
	 * seeds the same set of properties; anything here wins over a bundle
	 * per-property.
	 */
	styles?: StyleBundle;
	/**
	 * 1-based grid column. Only meaningful for an element sitting in a table's
	 * header (a `template_grid`'s `header` array, or a `grid_header`'s `content`):
	 * it pins that header cell over the given column (e.g. "Save Prof?" over the
	 * checkbox column). Read generically off any header child; ignored elsewhere.
	 */
	col?: number;
	/**
	 * Conditional classes: each key is a class token (space-separated tokens
	 * allowed) added to the element only while its value — a formula (see
	 * `formula.ts`) evaluated against the sheet's values — is truthy.
	 * Re-evaluated reactively. For value-driven visual state: a checkbox row
	 * greying out, a "filled" marker, a negative modifier turning red.
	 */
	class_when?: Record<string, Expr>;
	/**
	 * Conditional inline styles: each entry's `styles` bundle is merged onto the
	 * element while its `when` formula is truthy — after the static `styles`,
	 * later entries winning per-property. Re-evaluated reactively.
	 */
	style_when?: StyleWhen[];
}

/**
 * Keys of the value-bearing controls (`input`, `textarea`, `select`, `checkbox`)
 * that can be marked `live`.
 */
export interface LiveCapable {
	/**
	 * Editable in display mode as well as edit mode, for values that change during
	 * play (HP, spell slots). Saves on its own: a `select` / `checkbox` on change,
	 * an `input` / `textarea` on blur (or Enter, for an `input`). Only the
	 * character's owner and the GMs of the game it's approved in can edit it; for
	 * everyone else it renders as text. Not allowed on a `richtext` textarea.
	 */
	live?: boolean;
}

/** Where a placed roll icon's centre sits along one axis of its element's box. */
export type RollIconAnchor = "start" | "middle" | "end";

/**
 * Makes a `text`, `label` or `group` rollable (display mode only): a small dice
 * icon sits on the element, and activating it hands a roll to the host (the post
 * composer prefills it — nothing ever rolls automatically). Data, not code.
 */
export interface RollSpec {
	/**
	 * Required. A dice template: literal dice text with `${ref}` placeholders
	 * (ref paths only, no formulas), e.g. `"1d20+${str_mod}"`, `"${n}d6"`. Each
	 * ref becomes an integer (truncated; booleans 0/1; missing 0; non-numeric text
	 * is an error). Signs are tidied afterwards (`+-` to `-`, `+0` dropped).
	 */
	dice: string;
	/**
	 * Reason template, same `${ref}` syntax; refs may read text values (missing
	 * is ""). Defaults to the element's own text (a group's first `label` /
	 * `text` child). Trimmed and capped at 100 characters.
	 */
	reason?: string;
	/**
	 * Offer advantage / normal / disadvantage when rolling. The built dice must
	 * contain a single-die d20 term (`1d20` / `d20`); the first one is rewritten to
	 * `d20adv` (advantage) or `d20dis` (disadvantage).
	 */
	advantage?: boolean;
	/** `"add"` appends to the latest unposted roll instead of starting one. Default `"new"`. */
	mode?: "new" | "add";
	/**
	 * Anchor of the icon's centre on the element's box; an axis left out is
	 * `x: "start"` / `y: "middle"`. With neither, the icon follows a `text` /
	 * `label`'s text, or sits right/middle on a `group`. middle/middle is invalid.
	 */
	icon?: { x?: RollIconAnchor; y?: RollIconAnchor };
}

/** How a container flows its immediate children. */
export type OrientChildren = "horizontal" | "vertical";

export interface SectionElement extends BaseElement {
	type: "section";
	/** Default `"vertical"`. */
	orient_children?: OrientChildren;
	/**
	 * Preferred width inside a horizontal parent: one non-negative px, rem, or em
	 * length (or `0`). Never exceeds the container. Default `15rem`.
	 */
	width?: string;
	/** Share of leftover space the section takes; a non-negative number. Default `1`. */
	grow?: number;
	content: SheetElement[];
}

/**
 * Mints one DOM id; the bound control inside claims it (automatically when
 * sole, else the one flagged `attach_label`), and every `label` child points
 * `htmlFor` at it. Layout is a `class` on the group, not an enum.
 */
export interface GroupElement extends BaseElement {
	type: "group";
	content: SheetElement[];
	/** Makes the whole group a rollable row (see `RollSpec`). */
	roll?: RollSpec;
}

/**
 * Only meaningful inside a `group`, where it wires `htmlFor` to the group's
 * bound control.
 */
export interface LabelElement extends BaseElement {
	type: "label";
	text: string;
	roll?: RollSpec;
}

export interface InputElement extends BaseElement, LiveCapable {
	type: "input";
	name: string;
	maxlength?: number;
	/**
	 * `"int"` takes whole numbers only and stores them as numbers. Default
	 * `"text"`, which stores a string.
	 */
	value_type?: "int" | "text";
	/** With `value_type: "int"`, lets the value be negative. Default false. */
	allow_negative?: boolean;
	/**
	 * With `value_type: "int"`, `"signed"` shows non-negatives with a `+` where
	 * the value is read, never in the edit box.
	 */
	format?: "number" | "signed";
	/**
	 * Seed value used while nothing is stored (and written into the value
	 * document on first mount, in edit mode). Coerced to the `value_type`.
	 */
	default?: string | number;
	/**
	 * Key of a list of the template's system to suggest from while typing; any
	 * text is still accepted. Not with `value_type: "int"`.
	 */
	autocomplete?: string;
	/** Default `"full"`. */
	size?: SheetSize;
	/**
	 * When the enclosing `group` holds more than one bound control, marks this
	 * one as the target of the group's `label`(s). Ignored when it is the only
	 * bound control (that case wires automatically).
	 */
	attach_label?: boolean;
}

/**
 * Value doc: `name -> "<text>"`, or a Tiptap JSON document when `richtext` is set.
 */
export interface TextareaElement extends BaseElement, LiveCapable {
	type: "textarea";
	name: string;
	/** Ignored when `richtext`. */
	rows?: number;
	/** Ignored when `richtext`. */
	maxlength?: number;
	/**
	 * When `true`, the edit control is the full rich-text `Editor` (Tiptap)
	 * instead of a plain `<textarea>`, and the value is stored as a Tiptap JSON
	 * document rather than a string. Display mode renders that document as
	 * formatted HTML. `rows` / `maxlength` / `default` are ignored in this mode.
	 */
	richtext?: boolean;
	/**
	 * Seed value used while nothing is stored (and written into the value
	 * document on first mount, in edit mode). Ignored when `richtext`.
	 */
	default?: string;
	/**
	 * When the enclosing `group` holds more than one bound control, marks this
	 * one as the target of the group's `label`(s). Ignored when it is the only
	 * bound control (that case wires automatically).
	 */
	attach_label?: boolean;
}

export interface RepeaterElement extends BaseElement {
	type: "repeater";
	/**
	 * Form-field name; the key this repeater's row data lives under. Each row
	 * collects into a record keyed by its child elements' own `name`s, so the
	 * repeater's value is an array of those records.
	 */
	name: string;
	/**
	 * The row template: rendered once per row. Drop a `button` with an
	 * `on_click` of `{ "row": "add" }` / `{ "row": "remove" }` anywhere inside it
	 * to place the add / remove controls precisely (see `RepeaterRowAction`); the
	 * repeater still owns them (positioning, `min`/`max` gating) — the button only
	 * marks the spot.
	 */
	content: SheetElement[];
	/**
	 * Column headers, usually literal `text`. Never a `label`: a header describes
	 * a column across every row and `htmlFor` wires to one control, so
	 * association is via `aria-labelledby`. Row templates should carry no
	 * `label`s when `header` is set.
	 */
	header?: SheetElement[];
	/** Field arrangement within a row. Default "stack". */
	row_layout?: RowLayout;
	/**
	 * Column tracks, one whole token per entry: one per header cell plus one for
	 * every non-header cell a row can render. Validated against a closed
	 * vocabulary (see `validateColumns`); bad entries are dropped with a DEV
	 * warning. When any entry survives, header and rows become subgrids of these
	 * tracks, whatever the `row_layout`. Without one, `row_layout: "table"`
	 * derives the tracks (see `autoTable`).
	 */
	columns?: string[];
	/** Extra author class (resolved like `class`, bundles included) applied to each row wrapper. */
	row_class?: string;
	/** Text for the auto-rendered add control. Default "Add". */
	add_label?: string;
	/** Extra author class (resolved like `class`, bundles included) for the add control. */
	add_class?: string;
	/**
	 * Placement of the auto-rendered add control. Ignored when the template
	 * places its own add button (`on_click: { "row": "add" }`). Default "bottom".
	 */
	add_button_pos?: AddButtonPos;
	/** Minimum row count; the remove control is hidden at this floor. Default 0. */
	min?: number;
	/** Maximum row count; the add control is hidden at this ceiling. */
	max?: number;
}

/** How a computed `text` value is rendered. `"number"` is the default. */
export type ComputedFormat = "signed" | "number" | "text";

/**
 * Text the user never types. Two mutually exclusive forms, discriminated by
 * `formula`:
 *  - **literal** — `text` is rendered as-is: a column header inside a `grid`
 *    header, a note between fields, a row label.
 *  - **computed** — `formula` (an AST, see `formula.ts`) is evaluated against
 *    the sheet's values, recomputed whenever a referenced field changes,
 *    and the result is written back to the store under `name` so other formulas
 *    (and the saved character) can read it. `format` shapes the rendered result.
 *
 * `name` and `format` are only meaningful in the computed form; `name` is
 * required there (the write-back key).
 */
export interface TextElement extends BaseElement {
	type: "text";
	/** Literal content. Mutually exclusive with `formula`. */
	text?: string;
	/** Expression tree evaluated against the sheet's values. Mutually exclusive with `text`. */
	formula?: Expr;
	/** Write-back key for a computed result. Required with `formula`, unused with `text`. */
	name?: string;
	/**
	 * Presentation of a computed result. `"signed"` prefixes non-negatives with
	 * `+`. Ignored for a literal.
	 */
	format?: ComputedFormat;
	/** Computed form only. Default: the value's natural width. */
	size?: SheetSize;
	roll?: RollSpec;
}

/**
 * CSS `list-style-type` values a `list` may set via `marker`. Closed set;
 * `"none"` is for a list whose items draw their own bullet / number.
 */
export type ListMarker =
	| "disc"
	| "circle"
	| "square"
	| "decimal"
	| "decimal-leading-zero"
	| "lower-alpha"
	| "upper-alpha"
	| "lower-roman"
	| "upper-roman"
	| "none";

/**
 * An `<ol>` / `<ul>`. `variant` picks the tag (kept off `type`, which is the
 * discriminator). Typical use is a single `loop` child, which emits one `<li>`
 * per iteration; the loop's `class` / `class_when` / `styles` land on each `<li>`.
 * Transparent for value binding, like `section`.
 */
export interface ListElement extends BaseElement {
	type: "list";
	/** `"ordered"` → `<ol>`, `"unordered"` → `<ul>`. */
	variant: "ordered" | "unordered";
	/** Overrides the CSS `list-style-type`. Omit for the tag's default. */
	marker?: ListMarker;
	content: SheetElement[];
}

/**
 * Repeats its `content` template. Presentational only — unlike `repeater`
 * (runtime add / remove) and `grid` / `template_grid` (per-row value scope), a
 * `loop` adds NO value scope: body fields share the enclosing scope, so a bound /
 * computed field inside a loop writes one shared key every iteration (use a grid when
 * each iteration needs its own values).
 *
 * Two forms, discriminated by `items`:
 *  - **items** — one iteration per author-fixed entry; the entry's own keys
 *    resolve as `$item.<key>` refs in the body (e.g. `{ ref: "$item.label" }`).
 *  - **count** — a literal integer, or a formula over the enclosing scope
 *    (e.g. death-spiral crosses counted up to a stored value). Floored and
 *    clamped to `MAX_LOOP_ITERATIONS`.
 *
 * The body can read `$index` (0-based iteration number) as a ref. Setting both
 * `items` and `count` ignores `count` (DEV warn); neither renders nothing.
 */
export interface LoopElement extends BaseElement {
	type: "loop";
	/** Explicit form: one iteration per entry. Excludes `count`. */
	items?: Record<string, string | number | boolean | null>[];
	/** Compact form: iteration count, literal or a formula. Excludes `items`. */
	count?: number | Expr;
	content: SheetElement[];
}

/**
 * On click, write the scalar that `to` evaluates to into the field at ref path
 * `set` (same syntax as a formula ref — see `refs.ts`). `to` is a formula (see
 * `formula.ts`) evaluated at click time — so it can read `$index` (inside a
 * `loop`), the target field's current value, and any other field.
 */
export interface SetValueAction {
	/** Ref path of the scalar field to write (`harm`, `$row.used`, …). */
	set: string;
	/** Formula for the value to write, evaluated when the button is clicked. */
	to: Expr;
}

/**
 * Valid only inside a repeater's row template; binds by position. The repeater
 * owns the control: `"add"` renders once (on the last row) and hides at `max`;
 * `"remove"` renders on every row and hides at `min`.
 */
export interface RepeaterRowAction {
	row: "add" | "remove";
}

export type ClickAction = SetValueAction | RepeaterRowAction;

/**
 * A button with one declarative `on_click`:
 *  - `{ set, to }` — write the scalar at ref path `set`. The schema's
 *    only "an element changes another element's value" interaction, and the
 *    basis of clocks / tracks: put a `button` in a `loop` with an `on_click.to`
 *    of `$index + 1`, and clicking segment N sets a shared counter to N while
 *    the segments render "filled" via `class_when` / `style_when` comparing
 *    `$index` to that counter. A `clock` is this composition, not its own type.
 */
export interface ButtonElement extends BaseElement {
	type: "button";
	label: string;
	on_click: ClickAction;
}

export interface HeaderElement extends BaseElement {
	type: "header";
	text: string;
	/** Defaults to true (the site-wide dark `headerbar`); `false` renders a plain `<h2>`. */
	headerbar?: boolean;
	/**
	 * Defaults to true: what follows a header bar in a vertical `section` gets
	 * a margin on both sides, lining up with the bar's slanted ends.
	 */
	margin_content?: boolean;
}

export interface CheckboxElement extends BaseElement, LiveCapable {
	type: "checkbox";
	name: string;
	/**
	 * Seed value used while nothing is stored (and written into the value
	 * document on first mount, in edit mode).
	 */
	default?: boolean;
	/**
	 * When the enclosing `group` holds more than one bound control, marks this
	 * one as the target of the group's `label`(s). Ignored when it is the only
	 * bound control (that case wires automatically).
	 */
	attach_label?: boolean;
}

/**
 * One choice in a `select`. A bare string is shorthand for `{ value, label }`
 * with the two equal; the pair form is for when the stored value differs from
 * the visible text (a code, an id, an abbreviation).
 */
export type SelectOption = string | { value: string; label: string };

/**
 * A blank choice is offered unless `default` picks one. Value doc:
 * `name -> "<chosen value>"`.
 */
export interface SelectElement extends BaseElement, LiveCapable {
	type: "select";
	name: string;
	/** The choices, in menu order. */
	values: SelectOption[];
	/**
	 * Seed value used while nothing is stored (and written into the value
	 * document on first mount, in edit mode). Must match one option's `value`;
	 * when set, no blank choice is offered.
	 */
	default?: string;
	/** Default: the widest option's width. */
	size?: SheetSize;
	/**
	 * When the enclosing `group` holds more than one bound control, marks this
	 * one as the target of the group's `label`(s). Ignored when it is the only
	 * bound control (that case wires automatically).
	 */
	attach_label?: boolean;
}

/**
 * Driven by a `collapsible-toggle` elsewhere in the same scope, matched by
 * `name`; the trigger lives outside so it stays visible while closed.
 */
export interface CollapsibleElement extends BaseElement {
	type: "collapsible";
	/** Scope-local id a `collapsible-toggle` points its `target` at. Required. */
	name: string;
	/** Start collapsed. Default false (open). */
	collapsed?: boolean;
	content: SheetElement[];
}

export interface CollapsibleToggleElement extends BaseElement {
	type: "collapsible-toggle";
	/** `name` of the `collapsible` this toggles. */
	target: string;
	label: string;
}

export interface GridItem {
	/**
	 * Stable, server-minted id (see `BaseElement.id`) identifying this row
	 * across renames of `key`/`label`. Optional in hand-written JSON; the API
	 * mints one on save.
	 */
	id?: string;
	/** Sub-scope key this row's values nest under (`stats.str.*`). */
	key: string;
	/** Row label, emitted as the row's first cell. */
	label: string;
}

/**
 * A fixed-layout table: CSS-grid column tracks with each row a subgrid so cells
 * line up. Unlike a `repeater`, a table NEVER changes its row count — "repeat"
 * here is author-time expansion of a template, not a runtime control. The value
 * doc is `name: { <key>: { <field>: value, … }, … }`.
 *
 * A `template_grid` shares one `template` across `items` (child `name`s are
 * row-relative). Each item becomes a row whose first cell is a literal `text`
 * of `item.label` and whose remaining cells are `template`, scoped under
 * `name[item.key]`. `header` is rendered once on the tracks.
 */
export interface TemplateGridElement extends BaseElement {
	type: "template_grid";
	/** Form-field name; the key this table's value object lives under. */
	name: string;
	/** The fixed rows, in render order. */
	items?: GridItem[];
	/** The row template, rendered once per item. */
	template?: SheetElement[];
	/**
	 * Rendered once above the rows, on the same tracks. A child may carry `col`
	 * to pin it over a specific column.
	 */
	header?: SheetElement[];
	/**
	 * Makes every generated row label rollable; `${$row.*}` resolves per row and
	 * the reason defaults to the label.
	 */
	label_roll?: RollSpec;
	/**
	 * Track sizes, one whole token per entry, e.g.
	 * `["var(--char-sheet-label-col)", "3rem", "max-content"]`. Validated against
	 * a closed vocabulary (see `validateColumns`); bad entries are dropped with a
	 * DEV warning. Without a valid `columns` the tracks are derived (see
	 * `autoTable`).
	 */
	columns?: string[];
	/** Extra author class (resolved like `class`, bundles included) applied to every row wrapper. */
	row_class?: string;
}

/**
 * A fixed-layout table whose rows are each written out: `content` is an
 * optional leading `grid_header` then one `grid_row` per row (each carrying its
 * own `key`). The row label is just an ordinary first cell the author writes.
 * Same value doc as `template_grid`.
 */
export interface GridElement extends BaseElement {
	type: "grid";
	/** Form-field name; the key this grid's value object lives under. */
	name: string;
	/** An optional `grid_header` then the `grid_row`s. */
	content?: (GridHeaderElement | GridRowElement)[];
	/** Track sizes; see `TemplateGridElement.columns`. */
	columns?: string[];
	/** Extra author class (resolved like `class`, bundles included) applied to every row wrapper. */
	row_class?: string;
}

/**
 * One row of a `grid`'s `content`. `key` is the sub-scope coordinate
 * (`stats.str.*`); `content` is the row's cells in column order — the first is
 * usually a `label` / `text` acting as the row header.
 */
export interface GridRowElement extends BaseElement {
	type: "grid_row";
	/** Sub-scope key this row's fields nest under. */
	key: string;
	content: SheetElement[];
}

/**
 * The optional header row of a `grid`'s `content`, rendered once on the
 * grid's tracks. Each child cell may carry `col` to pin it over a specific
 * column.
 */
export interface GridHeaderElement extends BaseElement {
	type: "grid_header";
	content: SheetElement[];
}

export type SheetElement =
	| SectionElement
	| GroupElement
	| LabelElement
	| InputElement
	| TextareaElement
	| RepeaterElement
	| TextElement
	| ListElement
	| LoopElement
	| ButtonElement
	| HeaderElement
	| CheckboxElement
	| SelectElement
	| CollapsibleElement
	| CollapsibleToggleElement
	| TemplateGridElement
	| GridElement
	| GridRowElement
	| GridHeaderElement;

export interface SheetSchema {
	schema_version: number;
	/**
	 * Reference one by putting its name in an element's `class`; later class
	 * tokens win over earlier ones, and the element's own `styles` wins over all,
	 * per-property. Produces inline style only (no selector, pseudo-class, or
	 * media query).
	 */
	classes?: Record<string, StyleBundle>;
	elements: SheetElement[];
}
