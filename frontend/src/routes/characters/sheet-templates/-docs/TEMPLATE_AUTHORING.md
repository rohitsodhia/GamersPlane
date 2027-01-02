# Character Sheet Template Authoring Guide

How to build a GamersPlane character sheet template as the renderer works
**today**. A template is a single JSON document; the character sheet is what a
player sees and fills in when it's rendered for their character. This guide is
the reference for every element type, its keys, and the rules the renderer
enforces.

Everything here reflects the code in
`frontend/src/routes/characters/sheet-templates/-components/`.

### Visual builder

On a template you own, the **Visual** tab shows the real sheet in one of two
modes. In **Edit layout** you arrange and edit blocks; in **Preview** you fill in
the sheet as a player would, and nothing is saved. Every builder action edits
the same JSON you would write by hand, so the **Code** tab is always available
and either side can be used at any time; edits made in the Code tab show up in
the builder.

- In Edit layout mode, click a block to select it. An edit pane docks along the
  bottom of the window, so the template keeps its full width and scrolls to keep
  the selected block visible above it. The pane is tabbed: **Layers** (an outline
  of the whole template), **Block** (the block's path in the template, and the
  actions insert before or after, add inside, move, duplicate, delete, and select
  parent), **Settings** (its simple keys), and, for blocks that have them,
  **Lists** (such as a Templated Table's items and columns). It opens on Settings,
  and returns there when you click or add another block, unless you are on
  Layers. **Select parent** and the path links keep you on Block. **Layers** in
  the toolbar opens the pane on the Layers tab, with or without a block
  selected. Close the pane with the close button, `Esc`, or a click on blank
  canvas. The pane's add-inside button is named for what it adds: **Add column** on a Templated
  Table, **Add row** on a Table, **Add cell** on a Table row or Header row, **Add
  field** on a Group, and **Add inside** elsewhere.
- **Add element** in the toolbar opens a popover grouped as Layout, Fields,
  Text, and Tables and lists; entries the target can't hold are disabled, and
  a group with nothing the target can hold is left out. Fields adds just the
  control: **Text field** (`input`), **Long text** (`textarea`),
  **Checkbox**, or **Dropdown** (`select`). Layout also holds **Group**, which
  inserts a `group` with only a `label`; the canvas shows a **+ Add field**
  button in it that adds any input, text area, dropdown, or checkbox. The
  builder calls the `grid` element **Table**, `template_grid` **Templated
  Table**, `repeater` **Repeating rows**, and
  `list` **Bulleted list**. **Loop** and the add/remove
  row button are no longer in the menu; existing ones still render and edit,
  and the Code tab can add them. In the edit pane, `name` (shown as **Saved
  as**) and a few other rarely used keys sit under a collapsed
  **Advanced** section. The block goes inside the selected container, otherwise after the
  selected block, otherwise at the end of the template. An empty section, group, or
  collapsible shows its own add button, and the selected block has small add
  buttons for before, after, and inside; when the block sits side by side with
  its siblings (in a Row, a group, or table cells), they read left and right
  instead of before and after. You can only add sections and
  collapsibles at the template root; a template that already has other types there
  still loads and edits normally.
- The Layout group lists **Section**, **Row**, and **Column**, but they are all
  the same element. Adding a Row creates a `section` set to
  `orient_children: "horizontal"`, and adding a Column creates a `section` with
  `grow` and `width`. The builder labels a section "Row" when it is horizontal
  and "Column" when it has `width` or `grow`; the JSON never says `row` or
  `column`.
- A **Text field** has a **Type**: **Text** or **Whole number**
  (`value_type: "int"`, §4.1). Whole number adds an **Allow negative** checkbox
  (`allow_negative`), and its **Default** takes only whole numbers. Changing the
  type converts the default in the same undo step, and a default that isn't a
  whole number is removed. A negative default is removed too, unless **Allow
  negative** is on. Whole number also adds **Show + sign**
  (`format: "signed"`, §4.1). A **Text** field has **Suggestions**
  (`autocomplete`, §4.1) when its system has lists: **None**, or one of them by
  name. A key the system has no list for shows as `skill (missing)`. Changing the
  type to **Whole number** removes it in the same undo step.
- **Calculated field**, under Fields, adds a `text` with a `name` and
  `formula: 0`. Its **Saved as** behaves like any field's: in a group whose only
  field it is, the name follows the label and is edited from the group, and
  outside a group **Saved as** isn't under Advanced. **Show + sign** writes
  `format: "signed"` (§3.4), and turning it off removes the key.
- A calculated field's **Formula** is typed as text (§7.1), such as
  `floor(($row.score - 10) / 2)`, and saved as the JSON tree. Text that can't be
  read isn't saved, and the pane says why. So is a formula that depends on
  itself, directly or through other calculated fields; the error names the path
  (`total → bonus → total`). A name that isn't a field is saved with a warning,
  so you can write the formula first (publishing still requires it to resolve).
  **Insert field** puts a ref at the cursor, adding a `+` when it follows a
  value and replacing the `0` a new field starts with, and leaves out long text
  fields and the field itself. The **?** button lists the operators and
  functions. A formula that can't be written as text (a malformed tree, or a ref
  to a hyphenated name) is edited in the Code tab.
- On a field's `group`, the pane's **Label** edits its first `label`, and
  the field's saved `name` follows the label until you edit the name by hand
  (a name still generated from the old label, or a preset placeholder such as
  `field_2`, is renamed). **Label position** shows where the label is now (§2.2)
  and writes `stacked` or `inline` to the group's `class` only when you choose
  the other position.
- A **Header** with its bar on has **Add margins to the content below**
  (`margin_content`, §3.1), on by default.
- The first field added to a `group` gets **Label targets this field**
  (`attach_label: true`, under **Advanced**) automatically, and fields added
  after it don't. This covers adding, moving, dragging, and duplicating a field
  into a group. In a group where no field is checked, adding one checks the
  group's first existing field. Ticking the box on one field unticks it on the
  group's others in a single undo step. Unticking or removing a field doesn't
  check another one.
- **Repeating rows** need no buttons in their row template: whoever fills in
  the sheet gets move and remove controls on every row (§5.2).
- Inside a **Table**, the menu offers **Table row** (a `grid_row`)
  and **Header row** (a `grid_header`, only while the table has none, and always
  placed first). A new row copies the cells of the row it is added beside, with
  the next free `key` (`row_2`, `row_3`, and so on) and its first literal text
  cell reset to "Row N". An empty row or header shows an add button on the
  canvas.
- A template needs a `name` input and a `notes` textarea to be published. New
  templates start with both, as two boxed sections. If either is missing, the
  problem line above the canvas offers **Add it** or **Add them**, which appends
  the missing sections at the end in one step. The builder marks them Required,
  shows their **Saved as** read-only, and refuses to delete them (or a block
  holding them) or rename them away. Editing their label doesn't change the name.
- Edit layout mode points out problems as you work. An **error** is something
  publishing refuses, such as a duplicate name or a ref that doesn't resolve. A
  **warning** publishes but doesn't work, such as a toggle with no collapsible.
  On the canvas, a block with an error has a dashed red outline and one with only
  warnings a dotted amber one. In **Layers**, a circle marks an error and a
  triangle a warning, and a closed block counts the problems inside it. The edit
  pane lists the selected block's problems in full. The line above the canvas
  counts them all, and **Details** lists them; click one to select its block.
  **Publish** stays available, and the server has the final say.
- Shortcuts (outside text fields): `Delete` removes the selected block,
  `Ctrl`/`Cmd`+`Z` undoes, `Ctrl`/`Cmd`+`Shift`+`Z` redoes, `Ctrl`/`Cmd`+`D`
  duplicates, `Alt`+`ArrowUp`/`ArrowDown` moves, and `Esc` deselects and closes
  the edit pane.
- A **Text**, **Label**, or **Group** has a **Rollable** checkbox, and a
  Templated Table has **Rollable row labels**. Turning it on adds
  `{ "dice": "1d20" }` as `roll` (`label_roll` on a table), and turning it off
  removes it. The form edits every key in §9.3: **Dice**, **Reason**, **Offer
  advantage and disadvantage**, **When rolled** (`mode`), and **Icon
  position**, leaving defaults out of the JSON. Dice the roller wouldn't accept
  aren't saved; the pane says why. A `${…}` that names no field is saved with a
  warning, so you can write the roll before adding the field (publishing still
  requires it to resolve). A `roll` without a `dice` string is left to the Code
  tab.
- **Insert field**, beside Dice and Reason, lists the fields the roll can read
  from where it sits (this row, the loop, and the sheet), with a filter box, and
  puts the chosen `${…}` at the cursor. In Dice, a field inserted after a number
  or another field is added to it with a `+`. Dice leaves out long text fields,
  and Reason leaves out rich text ones. `$(…)` segments can be typed by hand.
- In Edit layout a rollable block shows its dice icon where the roll will put
  it. It only marks the spot: clicking it selects the block. Preview shows no
  dice icons.
- The builder covers adding, deleting, moving, and duplicating elements, plus
  basic keys such as `name`, text, and sizes. Keys that need more than a plain
  value (`class_when`, `on_click`, and
  select options given as `{value, label}` pairs) are listed in the edit pane
  and edited in the Code tab. So are a `columns` that isn't a list of
  strings and a loop's `items`; a table's `columns` list and a template grid's
  `{key, label}` rows have their own editors in the pane, as `style_when` does
  (§7.5).
- A table's **Columns**, under **Lists**, read **Automatic** until you set them
  (§5.6). **Use custom widths** writes the current automatic tracks to `columns`,
  one per column, for you to change. **Return to automatic** removes `columns`,
  as does deleting the last one. **Repeating rows** are a table when **Row
  layout** is **Table** or they have custom widths; otherwise the pane says their
  rows aren't a table, and the button that removes custom widths is named
  **Remove custom widths**.
- Beside **CSS classes**, **CSS styles** edits the block's `styles` (§8.2) as a
  semicolon-separated list, such as `color: red; padding: 0.5rem`. It saves when
  you leave the box or press `Enter`, and emptying it removes the key. If any
  part isn't a `property: value` pair, names a property that isn't allowed, or
  has a value that wouldn't work, nothing is saved and the pane says why. A
  repeated property keeps its last value. A problem already in the JSON shows
  under the box. A `styles` the box can't hold (a value that isn't a string, or
  has a `;` outside parentheses, say) is edited in the Code tab. `row_class` and
  `add_class` have no styles box.
- The first builder edit normalises the JSON's formatting (four-space
  indentation), so the Code tab may show whitespace changes beyond the edit.
- Renaming in the builder takes the references along. Changing a field's,
  table's, or collapsible's saved name (directly, or through a label edit that
  regenerates it), or a table row's key, updates formulas, `class_when`,
  `style_when`, `${ref}` placeholders in rolls, button `on_click.set` and `to`,
  and collapsible toggle targets in the same step, so one Undo reverts it all. A
  message says what changed whenever something referred to the old name.
- Where a `select`'s option values or a loop's `items` values spell the old name
  for a `$(...)` segment, those values are renamed too. An option's `label` is
  left as it is. Characters who had picked the old option need to pick it again
  after upgrading.
- Some references can't follow, and the message names the blocks to fix in the
  Code tab: a path segment after `$(...)` that names the renamed field for only
  some of the options; an option that one `$(...)` reads as the renamed field
  and another reads as something else; an option whose new value the dropdown
  already has; and a path that continues past a `$(...)` reading typed text.
- Editing JSON in the Code tab never rewrites references.

---

## 1. The big picture

### 1.1 Document shape

```jsonc
{
  "schema_version": 1,
  "classes": {                // optional — reusable style bundles (§8.3)
    "bubble": { "position": "absolute", "width": "30px" }
  },
  "elements": [               // required — the template, top to bottom
    { "type": "section", "content": [ /* ... */ ] },
    { "type": "template_grid", "name": "stats", /* ... */ }
  ]
}
```

- `schema_version` — schema version number. Currently `1`.
- `classes` — named style bundles any element can pull in by name (see §8.3).
- `elements` — an ordered array of **element nodes**. Each node has a `type`
  discriminator that selects the component that renders it. Container nodes carry
  their children in `content`; the renderer walks that recursively.

### 1.2 How a sheet renders

The renderer (`SheetRenderer`) walks `elements` in order and maps each node's
`type` to a component. Unknown `type` values render nothing (with a dev-console
warning). The whole tree is rendered inside a **value store** provider that every
input binds to.

A block the renderer can't handle (a `select` with no `values`, say) shows "This
block can't be shown." in its place, and the rest of the sheet renders as usual.

### 1.3 Edit mode vs. display mode

The sheet renders in one of two modes:

- **edit** — inputs are real form controls; the user types into them; computed
  fields and defaults are written back into the store.
- **display** — every control renders its stored value as static text
  (`input`/`textarea`/`select` → a `<span>`, `checkbox` → `✓` or blank, §4.4).
  A `collapsible` with nothing filled in is left out (§9.2). Buttons
  render but do nothing. Missing defaults and computed values are filled in
  once at the start (§10); after that the store is only written by `live`
  fields (§4.5), which stay editable.

You author one template; the mode is chosen at render time. You don't need to do
anything special for display mode, but keep it in mind: a template that only makes
sense while editing (e.g. a bare button with no visible result) will look empty
in display.

### 1.4 The value document and scope

What the user types is stored in a structure that mirrors the template's **scope**
nesting, not its visual nesting:

- A scalar control (`input`, `select`, `textarea`, `checkbox`, computed `text`)
  contributes **one key** to its current scope: `name → value`.
- `section`, `group`, `list`, `loop` are **transparent** — their
  children write into the parent scope. They add no nesting.
- A `repeater` contributes one key holding an **array**, one entry per row:
  `name → [ { ...row }, { ...row } ]`.
- A `template_grid` or `grid` contributes one key holding an **object**, one
  entry per fixed row,
  keyed by the row's `key`: `name → { str: { ...row }, dex: { ...row } }`.

**Naming rule.** Names and keys use only letters, numbers, and underscores (no
spaces or hyphens):

- Every element's `name` must also start with a letter, and can't be `true` or
  `false`.
- A `grid_row`'s `key`, a `template_grid` item's `key`, and the keys of a
  `loop`'s `items` entries may start with a digit (`levels.1.slots`).

Publishing rejects a template that breaks the rule. A draft that breaks it can
still be saved.

So a template with a top-level `name` input, a `classes` repeater, and a `stats`
grid produces:

```jsonc
{
  "name": "Gandalf",
  "classes": [ { "class": "Wizard", "level": "20" }, { "class": "Fighter", "level": "2" } ],
  "stats": { "str": { "score": "15", "mod": 2 }, "dex": { "score": "10", "mod": 0 } }
}
```

That example (and every value-document example in this guide) is written with
`name`s and grid row `key`s for readability. The stored document actually uses
each field's and grid row's **`id`** (§1.5) in their place — e.g.
`{ "3f9a0c1e": "Gandalf", … }` — so renaming a field or a grid row's `key` never
disconnects the values characters have already saved. You never write ids into
a template yourself, and you still refer to fields by `name` everywhere (formulas,
`on_click.set`); the renderer translates.

**Why scope matters:** formulas and conditional styles (§7) refer to fields by
a **ref path** that follows this nesting: `stats.str.score` is the `score` field
in the `str` row of the `stats` grid, starting from the template root. Inside a row,
`$row.score` means "the `score` field of the row I'm in". See §7.2.

### 1.5 Keys every element can carry

Regardless of `type`, any node may include:

| Key | Type | Purpose |
|---|---|---|
| `id` | string | Stable identifier, used as the React key. Optional in hand-written JSON (the renderer falls back to the tree path). On a value-bearing node — `input`/`textarea`/`select`/`checkbox`, a computed `text`, a `repeater`/`grid`/`template_grid`, or a grid row (an `items[]` entry or a `grid_row`) — leave it blank and the API mints one on save; don't type your own. Publish tracks that field by this id, not by `name`, so renaming `name` later doesn't lose it — but changing what kind of field an id is attached to (e.g. `input` → `select`) is rejected; give it a new (blank) id instead. |
| `class` | string | Space-separated class tokens. Each token is the name of a `classes` bundle (§8.3) or a short utility name such as `stacked` (§8.1), which the renderer prefixes with `char-sheet--` automatically. Authored as `class`, not `className`. |
| `styles` | object | Inline style overrides, restricted to an allowlist of properties and value formats (§8.2). Authored kebab-case like CSS. |
| `class_when` | object | Conditional classes — `{ "token": <formula> }`. The token is added while its formula is truthy. Re-evaluated reactively. (§7.5) |
| `style_when` | array | Conditional inline styles — `[ { "when": <formula>, "styles": { ... } } ]`. Merged on while `when` is truthy. (§7.5) |
| `col` | number | 1-based grid column. Only meaningful on a cell inside a `grid` / `repeater` **header** — pins that header label over a specific column, and it names the field in that column (§5.1, §5.3). On a `repeater` it needs a table (§5.1). Ignored elsewhere. |

### 1.6 What saving and publishing refuse

**Saving a draft** refuses JSON it can't use, and says where it is:

- `autocomplete` anywhere but a text `input` (§4.1), or a value that isn't a list
  key: up to 30 lowercase letters, digits, and underscores, starting with a
  letter.
- A value of the wrong type. `name`, `key`, `id`, `class`, `text`, button and
  item labels, `target`, `row_class`, `add_label`, and `add_class` are strings.
  `col`, `min`, `max`, `maxlength`, and `rows` are numbers, and a loop's `count`
  is a number or a formula. `attach_label`, `headerbar`, `margin_content`,
  `collapsed`, and `richtext` are booleans.
- `styles`, each `classes` bundle, and each `style_when` entry's `styles` are
  objects whose values are strings or numbers. `class_when` is an object, and
  `style_when` is a list of `{ "when", "styles" }`.
- `items` is a list of objects, `columns` is a list of strings, `values` is a
  list of strings or `{ "value", "label" }` pairs of strings, and `on_click` is
  `{ "set", "to" }` or `{ "row": "add" | "remove" }`.
- A `default` of the wrong type: a string or number for `input` and `textarea`
  (a rich text box also takes a document), a string for `select`, and a boolean
  for `checkbox`.
- JSON nested more than 200 levels deep (elements nest at most 64 deep), or a
  number that isn't finite.

Unknown keys are ignored, and `null` for one of the keys above reads as leaving
it out.

**Publishing** also needs a `name` on every value field (`input`, `textarea`,
`select`, `checkbox`, computed `text`, `repeater`, `grid`, and
`template_grid`), a `key` on every `grid_row` and `template_grid` item,
unique within its table, and `values` on every `select`. No two value fields in
one scope (§1.4) can share a `name`, though a `collapsible` may share a field's
name. It checks names (§1.4) and formulas and refs (§7.2) too, and that every
`autocomplete` names a list of the template's system.

---

## 2. Containers & layout

### 2.1 `section`

The organization element: a titled-by-convention block (usually a `header`
followed by content) with a styling hook, and the only layout wrapper.
It is borderless by default; add `boxed` to draw a border, padding, and rounded
corners around it. A `section` stacks its children vertically by default. To
place things side by side, set `orient_children: "horizontal"` on it (§2.4).
Transparent for values.

```jsonc
{ "type": "section", "content": [
  { "type": "header", "text": "Identity" },
  { "type": "group", "content": [
    { "type": "label", "text": "Name" },
    { "type": "input", "name": "name" }
  ] }
] }
```

Children stack, one per line (flex column). A boxed section:

```jsonc
{ "type": "section", "class": "boxed", "content": [ /* ... */ ] }
```

| Key | Type | Notes |
|---|---|---|
| `orient_children` | `"horizontal"` \| `"vertical"` | Optional. How the immediate children flow (§2.4). Default `"vertical"`. |
| `width` | string | Optional. Preferred width as a flex item of a horizontal parent (§2.4). |
| `grow` | number | Optional. Share of leftover space as a flex item of a horizontal parent (§2.4). |
| `content` | array | Child elements. |

A section with `"orient_children": "horizontal"` lays its children side by side
and wraps them onto the next line when there isn't room.

### 2.2 `group`

The label-wiring container. A `group`:

- mints one DOM id,
- gives it to the one bound control inside it (or, when there are several bound
  controls, the one flagged `attach_label: true`),
- and every `label` child points its `htmlFor` at that id.

Where the label goes depends on where the group sits, and you rarely need to set
it:

- **In a column** (a vertical `section`, a `collapsible`, the template root, and
  so on): the label is beside the control, in a fixed-width column
  (`--char-sheet-label-col`, settable, §8.2) so a stack of groups lines up.
- **Side by side** (directly in a horizontal `section`, or in a `repeater` row
  with `row_layout: "row"` that isn't a table): the label is above the control.
  Several controls stay side by side under the label.

Change it with a `class` on the group:

- `stacked` — label above, with everything in the group stacked under it,
- `inline` — label beside the control. Side by side, the label is only as wide
  as its text,
- `centered`, where the label is above — the label and the value or control
  centered under it. Use it for short values such as a computed bonus.
- `plain` — no box around a number (below).

**Boxed numbers.** Where the sheet is read, a number whose label is beside it in
a column gets a thin outline, centred in it, so a column of scores is easy to
scan. That is a group with a label and one value: a whole number `input` or a
computed `text` that works out to a number. Literal `text` such as a unit may sit
beside it. The visual builder's **Box around the number** setting turns it off by
writing `plain`.

- There is no box in a table, where the label is above (side by side, or
  `stacked`), on an `inline` group side by side, on text fields or checkboxes, or
  while editing.
- A `live` field the viewer can edit stays a filled input, its number centred the
  same way. Someone who can't edit it sees the box.
- A border of your own on the group or around the value (`styles`, a bundle, or
  `boxed`) replaces the box, and your `text-align` wins over the centring.

**Text fields side by side.** A text `input` without a `size`, in a labelled
group with one control that is side by side, has a set width, the same when read
and edited: `lg` (`12.5rem`), or `md` (`6.25rem`) when its `maxlength` is 20 or
less. This keeps short values from pulling the next field in, and longer values
wrap. A `size`, or a `width` in the input's `styles`, replaces it. On a sheet
37.5rem or narrower, the `lg` ones share each line two at a time (except `inline`
groups). Groups in a column, in a table, or with several controls are not
affected.

```jsonc
{ "type": "group", "content": [
  { "type": "label", "text": "Class" },
  { "type": "input", "name": "class" }
] }
```

Multiple bound controls in one group:

```jsonc
{ "type": "group", "content": [
  { "type": "label", "text": "Speed" },
  { "type": "input", "name": "speed", "attach_label": true },
  { "type": "input", "name": "speed_unit" }
] }
```

Bound-control types that can own a group's label: `input`, `textarea`, `select`,
`checkbox`. A computed `text` cannot (it renders a read-only `<span>`, so a
label beside it is just literal `text`, not a `<label>`).

### 2.3 `list`

An `<ol>` or `<ul>` wrapper. Transparent for values. Typical use is a single
`loop` child that emits one `<li>` per iteration.

| Key | Type | Notes |
|---|---|---|
| `variant` | `"ordered"` \| `"unordered"` | Required. Picks `<ol>` / `<ul>`. |
| `marker` | string | Optional. Overrides `list-style-type`. One of: `disc`, `circle`, `square`, `decimal`, `decimal-leading-zero`, `lower-alpha`, `upper-alpha`, `lower-roman`, `upper-roman`, `none`. |
| `content` | array | Child elements. |

```jsonc
{ "type": "list", "variant": "ordered", "content": [
  { "type": "loop", "count": 5, "content": [ { "type": "text", "text": "Wound" } ] }
] }
```

### 2.4 Side by side: `orient_children`, `width`, and `grow`

`section` is the only layout wrapper; there is no separate row or column
element. A "row" is a section set to `orient_children: "horizontal"`, and a
"column" is a section with `width` and `grow`. The two are the same element with
different keys, and they combine freely.

`orient_children` sets how a section's **immediate children** flow:

- `"vertical"` (the default): one per line, stacked, each stretched to the
  container's width.
- `"horizontal"`: side by side, **wrapping onto the next line when there isn't
  room**. Nothing lines up across lines: each item simply takes its place after
  the previous one, and the ones that don't fit drop underneath. Sections with
  header bars stack sooner (see below).

Both orientations use the same `0.75rem` gap. The key is not valid on any other
type (the API rejects it on save), and any other value is rejected on save. The
renderer ignores an unknown value and uses the default. A `group` is unaffected
by this key: its own orientation (label beside the control, or `stacked` for
label above) is separate.

In a horizontal section, a child `section` takes a share of the line, and any
other child is content-sized (it takes only the room it needs). A section's
`width` and `grow` set how big its share is. They only matter when its **parent
is horizontal**; elsewhere they are ignored.

| Key | Type | Notes |
|---|---|---|
| `width` | string | Optional. The preferred width: **one** non-negative length in `px`, `rem`, or `em` (or `0`). Not `fr`, `%`, `auto`, `minmax()`, `calc()`, or `var()`. The section never grows wider than its container. Default `15rem`. |
| `grow` | number | Optional. How leftover space on the line is shared: a section with `grow: 2` takes twice the extra room of one with `grow: 1`; `0` keeps the section at its `width`. Non-negative. Default `1`. |

A section shrinks below its `width` when the container is narrower than it, and
wraps to its own line when the line is full. With the defaults, sections side by
side share each line equally and wrap beneath each other as the sheet narrows. A
`width` in a section's `styles` (§8.2), with neither key, fixes its width
instead.

**Columns with header bars.** When any section in a horizontal section starts
with a header bar (§3.1), its sections each take a full line on a sheet 52.25rem
or narrower (about a 900px window). One with a `width` or `grow`, or a `width` in
its `styles`, isn't widened and wraps as above.

The primary tool is a horizontal section of sections. Give one a `width` or a
`grow` only where the equal shares aren't what you want:

```jsonc
{ "type": "section", "orient_children": "horizontal", "content": [
  { "type": "section", "width": "20rem", "grow": 2, "content": [ /* ... */ ] },
  { "type": "section", "width": "12rem", "content": [ /* ... */ ] }
] }
```

On a wide sheet the two inner sections share the line. When the sheet is too
narrow for both, the second wraps underneath and they stretch to fill their
lines.

A horizontal section accepts **any** children, mixed freely: groups, sections,
nested horizontal sections, fields. This is the quick way to put a few small
items on one line, for example three fields side by side, each with its label
above (§2.2):

```jsonc
{ "type": "section", "orient_children": "horizontal", "content": [
  { "type": "group", "content": [
    { "type": "label", "text": "HP" }, { "type": "input", "name": "hp", "size": "sm" }
  ] },
  { "type": "group", "content": [
    { "type": "label", "text": "AC" }, { "type": "input", "name": "ac", "size": "sm" }
  ] },
  { "type": "group", "content": [
    { "type": "label", "text": "Speed" }, { "type": "input", "name": "speed", "size": "sm" }
  ] }
] }
```

Wrapping is driven by the width available to the sheet itself (its container),
not the browser window, so the same sheet lays out correctly in a narrow panel
beside a forum post. Horizontal sections nest: a nested one is a single item of
its parent, and its own children wrap inside it.

```jsonc
{ "type": "section", "orient_children": "horizontal", "content": [
  { "type": "section", "content": [ /* ... */ ] },
  { "type": "section", "content": [ /* ... */ ] }
] }
```

---

## 3. Text & headings

### 3.1 `header`

A section heading — renders an `<h2>`. No value.

| Key | Type | Notes |
|---|---|---|
| `text` | string | Required. |
| `headerbar` | boolean | Optional, default `true`: the heading renders as the site-wide dark heading bar (the `headerbar hb-dark` classes). Set `false` for a plain `<h2>` you can style with `class`. |
| `margin_content` | boolean | Optional, default `true`: what follows the bar gets margins (below). Only used with the bar. |

In a vertical `section`, everything after a header bar gets a margin on both
sides, so that it lines up with the bar's slanted ends. The bar itself keeps its
full width, and so does a later header bar in the section, whose own
`margin_content` then applies to what follows it. Set `margin_content: false` for
content that should reach the edges. There are no margins on a sheet 37.5rem or
narrower, after a plain header, after a header that isn't directly in a
`section`, or on an element with `position: absolute`.

```jsonc
{ "type": "header", "text": "Abilities" }
{ "type": "header", "text": "Notes", "headerbar": false }
```

### 3.2 `label`

A `<label>`. Only meaningful **inside a `group`** — it wires its `htmlFor` to
that group's bound control. Outside a group it renders with no association.
Carries no value.

```jsonc
{ "type": "label", "text": "Alignment" }
```

### 3.3 `text` — literal

Text the user never types: a column header, a note between fields, a row label.
No value, no store contact. Use `text` and **not** `formula`.

```jsonc
{ "type": "text", "text": "Modifiers apply after armour." }
```

### 3.4 `text` — computed

A read-only value derived from other fields. Use `formula` + `name` and **not**
`text`.

| Key | Type | Notes |
|---|---|---|
| `formula` | expression | Required. An expression tree (§7) that reads other fields by ref path (§7.2); recomputed whenever a referenced field changes. |
| `name` | string | Required with `formula`. The result is written back into the store under this key (edit mode) so other formulas and the saved character can read it. |
| `format` | string | Optional. `"number"` (default) → the number as-is; `"signed"` → non-negatives get a leading `+`; `"text"` → stringified. Booleans render `yes` / `no`. Decimals are shown to about 12 significant digits, so `3 × 0.1` reads `0.3`. |
| `size` | string | Optional. A width token (§4.1). Default: the value's natural width. Not allowed on a literal `text`. |

A formula that reads its own result, directly or through other computed fields
(`total` reads `bonus`, which reads `total`), still shows a value, but the result
isn't written to the store (dev-console warning). Fields that read it see the
value stored for it earlier, or `0` if there is none.

```jsonc
// In a grid row, next to that row's `score` input:
{
  "type": "text",
  "name": "mod",
  "format": "signed",
  "formula": { "op": "floor", "args": [
    { "op": "/", "args": [ { "op": "-", "args": [ { "ref": "$row.score" }, 10 ] }, 2 ] }
  ] }
}
```

---

## 4. Input controls

All four bind to the value store by `name`, scoped to the element's position in
the tree. None carries its own label — put a sibling `label` in the enclosing
`group` (§2.2). All accept `default` (§6).

### 4.1 `input`

Single-line text field.

| Key | Type | Notes |
|---|---|---|
| `name` | string | Required. Storage key. |
| `value_type` | string | Optional. `"int"` for a whole number; `"text"` (the default, usually left out) for anything. |
| `allow_negative` | boolean | Optional, default `false`. Only meaningful with `value_type: "int"`. |
| `format` | string | Optional. `"number"` (default) or `"signed"`. `"signed"`, with `value_type: "int"`, shows non-negatives with a leading `+` (`+3`, `+0`) where the value is read; the edit box, the stored value, and formulas are unaffected. Any other value is rejected when the template is saved. |
| `maxlength` | number | Optional. Forwarded to the input's `maxLength`. |
| `default` | string \| number | Optional. Coerced to the `value_type`: a string, or a number for `"int"`. |
| `autocomplete` | string | Optional. The key of a list to suggest from while typing (below). Text inputs only. |
| `size` | string | Optional. A width token, below. Default `full`; for a whole number it follows `maxlength`. |
| `attach_label` | boolean | Optional. See §2.2. |

```jsonc
{ "type": "input", "name": "score", "value_type": "int", "maxlength": 2, "default": 10 }
```

**Whole numbers.** A `value_type: "int"` input takes digits only, with an
optional leading `+`, and saves a number (`+3` is saved and shown as `3`).
Without `allow_negative` a phone shows its number pad. With it, a leading `-` is
also accepted and the phone shows its normal keyboard, since iOS number pads
have no minus key. A value saved while the field was text stays as it is until
edited: one that isn't a whole number (`12 (+1)`) still shows, and can be
deleted from, have digits changed, or be replaced. These rules apply in the
browser only; stored values aren't checked when saved.

**Suggestions.** `autocomplete` names one of the lists the site manages for the
template's system, such as `"skills"`. The visual builder's **Suggestions**
setting shows which there are; the `custom` system has none. Matches appear after
two characters, and players can still type anything. What they type that isn't on
the list is reviewed by the site before others see it. Only text inputs take it.
Publishing fails if the system has no list with that key, and if a list is later
removed the field is a plain text input.

```jsonc
{ "type": "input", "name": "skill", "autocomplete": "skills" }
```

**Sizes.** `input`, `select`, and computed `text` (§3.4) take one `size` token
from this closed set; anything else is ignored (dev-warned) and rejected when
the template is saved. The token sizes the control and its display-mode value
alike, so a sheet looks the same in both modes.

| `size` | Width | Fits |
|---|---|---|
| `xs` | `2.5rem` | a score, a level, a two-digit number |
| `sm` | `3.75rem` | a modifier, a three-digit number |
| `md` | `6.25rem` | a short word or a name fragment |
| `lg` | `12.5rem` | a name, a title |
| `full` | all the available space | a field that should fill its line or cell |

Widths never exceed the container. Defaults without a `size`: a text `input` is
`full` (in a `group` that is the space beside or under its label; in a
`section`, the section), except in a labelled group side by side, where it is
`lg` or `md` (§2.2); a `select` and a computed `text` keep their natural content
width.

A whole number `input` (`value_type: "int"`) takes its default from `maxlength`,
so you rarely need to give it a `size`:

| `maxlength` | Default `size` |
|---|---|
| `1` or `2` | `xs` |
| `3`, `4`, or none | `sm` |
| `5` or more | `md` |

In a table (`template_grid`, `grid`, or a `repeater` that is one, §5.1) the column
track decides the width: an `input` without a `size`, whole number or not, fills
its column, so leave `size` off there. How a cell's content sits in its column is
covered in §5.5.

### 4.2 `textarea`

Multi-line text field. Display mode preserves newlines.

| Key | Type | Notes |
|---|---|---|
| `name` | string | Required. |
| `rows` | number | Optional. Visible row count. Ignored when `richtext`. |
| `maxlength` | number | Optional. Ignored when `richtext`. |
| `default` | string | Optional. Ignored when `richtext`. |
| `richtext` | boolean | Optional. When `true`, the edit control is the full rich-text `Editor` instead of a plain `<textarea>`, and the value is stored as a Tiptap JSON document (not a string). Display mode renders it as formatted HTML. |
| `attach_label` | boolean | Optional. |

```jsonc
{ "type": "textarea", "name": "backstory", "rows": 4 }
{ "type": "textarea", "name": "bio", "richtext": true }
```

You can switch `richtext` on or off on a published field. Characters keep what
they had: plain text shows in a rich box one paragraph per line, and rich text
shows in a plain box as its text alone. Formatting is lost once the character is
saved again after an edit in the plain box.

### 4.3 `select`

Single-choice dropdown (built on the shared React-Aria `Select`; the trigger
sizes to the widest option). A blank choice is offered unless `default` picks
one.

| Key | Type | Notes |
|---|---|---|
| `name` | string | Required. |
| `values` | array | Required. Each entry is a bare string (value === label) or a `{ "value", "label" }` pair (use the pair when the stored value differs from the visible text). |
| `default` | string | Optional. Must match one option's `value`. When set, no blank choice is offered. |
| `size` | string | Optional. A width token (§4.1). Default: the widest option's width; `full` fills the available space. Display mode shows the label in the same width. |
| `attach_label` | boolean | Optional. |

```jsonc
{
  "type": "select",
  "name": "alignment",
  "default": "tn",
  "values": [
    { "value": "lg", "label": "Lawful Good" },
    { "value": "tn", "label": "True Neutral" },
    { "value": "ce", "label": "Chaotic Evil" }
  ]
}
```

```jsonc
{ "type": "select", "name": "size", "values": [ "Small", "Medium", "Large" ] }
```

### 4.4 `checkbox`

Single boolean. Renders a box in edit mode. In display mode a checked one shows
`✓` and an unchecked one shows nothing, in the same space (screen readers hear
"Not checked"). A box you gave a border or a size, such as a bubble (§8.3), keeps
its empty shape. A `live` checkbox (§4.5) is still a box for those who can change
it; everyone else sees `✓` or `—`.

| Key | Type | Notes |
|---|---|---|
| `name` | string | Required. |
| `default` | boolean | Optional. |
| `attach_label` | boolean | Optional. See §2.2. |

```jsonc
{ "type": "checkbox", "name": "save_prof" }
```

### 4.5 `live` — editable during play

Add `"live": true` to a value field that changes while the character is being
played — hit points, inspiration, spell slots, ammo — so it can be changed
without going to the edit page. It is the only thing `live` does: a live field
is a normal field that also stays an editable control in display mode (the
character page and the game bar's sheet panel). Computed values that read it
update immediately.

| Key | Type | Notes |
|---|---|---|
| `live` | boolean | Optional. Allowed on `input`, `textarea`, `select` and `checkbox` only (any other element type is rejected, as is a non-boolean value), and not on a `richtext` textarea. Works anywhere those do, including inside `grid` rows and `repeater` rows. |

```jsonc
{ "type": "input", "name": "hp", "maxlength": 3, "live": true }
{ "type": "checkbox", "name": "inspiration", "live": true }
```

- **Who can edit:** the character's owner, and any GM of the game the character
  is *approved* in (not one where it is only pending). Everyone else sees the
  field as plain text, like any other display-mode field.
- **When it saves:** a `checkbox` or `select` saves the moment it changes. An
  `input` saves when it loses focus or Enter is pressed; a `textarea` when it
  loses focus. Nothing is sent if the value is the same as the last saved one.
  The field dims while the save is in flight.
- **If a save fails** an error message appears beside the field and the field
  goes back to its last saved value. If you have typed something else since, that
  stays and saves next. A change made while a save is in flight is sent after it.
- **Repeaters:** rows still can't be added or removed in display mode, and a
  live field in a repeater can only change a row that already exists.
- **Edit mode** is unchanged; it saves the whole sheet with the Save button.
  Changes made on the display page overwrite the stored value for that field
  only; the last write wins against an edit page that was already open.

---

## 5. Structured & repeating data

### 5.1 `repeater` — user-controlled rows

A repeatable group of fields with runtime **add / remove** controls. Its value
is an array of row records, each keyed by its child elements' own `name`s.

| Key | Type | Notes |
|---|---|---|
| `name` | string | Required. Storage key (holds the array). |
| `content` | array | Required. The **row template** — rendered once per row. |
| `header` | array | Optional. Column headers, rendered once above the rows. Use literal `text`, never `label` (a header describes a whole column, not one control). When `header` is set, put no `label`s in the row template. |
| `row_layout` | `"stack"` \| `"row"` \| `"table"` | Optional. Field arrangement within a row. Default `"stack"`. `"row"` puts the fields side by side, wrapping as space runs out. `"table"` makes the rows a table with automatic column widths (§5.6). |
| `columns` | string[] | Optional. Grid track list (§8.4). One entry per header cell **plus one for every non-header cell a row can render** (an add/remove `button`, a toggle), in template order. A `collapsible` takes no entry: it spans the row on its own line, under the other cells (§9.2). A `repeater` with `columns` is a table with those widths, whatever its `row_layout`. |
| `row_class` | string | Optional. Extra class or `classes` bundle on each row wrapper. |
| `add_label` | string | Optional. Text for the auto-rendered add control. Default `"Add"`. |
| `add_class` | string | Optional. Extra class or `classes` bundle on the add control. |
| `add_button_pos` | string | Optional. `"top"`, `"bottom"` (default), `"header"` (needs `header`), `"row-end"` (trailing the last row). Ignored when the template places its own add button (§5.2), except while there are no rows. |
| `min` | number | Optional. Minimum rows; remove is hidden at this floor. Default `0`. |
| `max` | number | Optional. Maximum rows; add is hidden at this ceiling. |

**Which template cells get a header column:** `group`, `input`, `textarea`,
`select`, `checkbox`, `text`. An add/remove `button` (§5.2),
`collapsible-toggle`, and `collapsible` consume no header slot and don't shift
column alignment.

A header also names its field for screen readers. Headers go to those cells in
order; in a table, one with `col` names the cell in that column (counting
every cell but a `collapsible`), and the headers after it carry on from there.
In a table, each header sits over the cell it names, so a button placed before
a field keeps its own column with nothing above it. A `repeater` is a table
when it has `row_layout: "table"` or `columns`; its cells and headers are then
aligned as in §5.5.

```jsonc
{
  "type": "repeater",
  "name": "classes",
  "row_layout": "table",
  "header": [
    { "type": "text", "text": "Class" },
    { "type": "text", "text": "Level" }
  ],
  "content": [
    { "type": "group", "content": [ { "type": "input", "name": "class" } ] },
    { "type": "group", "content": [ { "type": "input", "name": "level" } ] },
    { "type": "collapsible-toggle", "target": "note", "label": "Note" },
    { "type": "button", "label": "[ Add Class ]", "on_click": { "row": "add" } },
    { "type": "collapsible", "name": "note", "collapsed": true, "content": [
      { "type": "textarea", "name": "note", "rows": 2 }
    ] }
  ]
}
```

### 5.2 Add / remove controls

The repeater provides these controls itself. The add control auto-renders
(position via `add_button_pos`, text via `add_label`). **Row controls** (move
up, move down, and remove) appear automatically while editing, when a row is
hovered or focused, or through a **⋮** button after a tap. Remove (**×**) is
hidden at `min`.

To place an add or remove control yourself, drop a `button` into the row
template with an `on_click` of `{ "row": "add" }` or `{ "row": "remove" }`. It
binds to the enclosing repeater **by position** — no `name` reference — and the
repeater still owns it:

- `{ "row": "add" }` — rendered once, on the last row, at the button's spot.
  Replaces the auto-rendered add control and `add_button_pos`, which return
  while there are no rows. Hidden at `max`.
- `{ "row": "remove" }` — rendered on every row at the button's spot. Replaces
  only the **×** in the row controls. Hidden at `min`. Don't put it at the right
  end of the row, where **⋮** covers it on touch screens.

Only buttons in a repeater's own row template count, not a nested repeater's.

Because it is a real `button` (§9.1) it takes `label`, `class`, `class_when`,
`style_when`, and is inert in display mode. A `row` action outside a repeater is
a no-op (DEV-warned).

```jsonc
{ "type": "button", "label": "Delete", "on_click": { "row": "remove" } }
```

### 5.3 `template_grid` and `grid` — fixed tables

A fixed-layout table on CSS-grid tracks, with each row a subgrid so cells line
up. A table **never changes its row count** — "repeat" here is author-time
template expansion, not a runtime control. Value doc:
`name → { <key>: { <field>: value } }`.

There are two element types. Use a `template_grid` when every row has the same
cells and only the label and key differ; use a `grid` when each row is written
out by hand (different cells per row, or a label you want to style). A layout
that puts one type's keys on the other, or uses the old `row` key, is rejected
at save. The builder calls them **Templated Table** (`template_grid`) and
**Table** (`grid`).

Keys common to both:

| Key | Type | Notes |
|---|---|---|
| `name` | string | Required. Storage key (holds the object). |
| `columns` | string[] | Optional. Grid track list (§8.4), one entry per column. Without it, the widths are automatic (§5.6). |
| `row_class` | string | Optional. Extra class or `classes` bundle on every row wrapper. |

A field in a table is named, for screen readers, by its row's label (a first
cell that is a `label` or literal `text`) and its column's header. Each cell but a
`collapsible` (§9.2) takes one column, so headers run from the first column (the
label column included) unless `col` pins them. A `group` cell with its own
`label` keeps that name. Cells and headers are aligned as in §5.5.

#### `template_grid` — `items` + `template`

| Key | Type | Notes |
|---|---|---|
| `items` | array | `[ { "key", "label" } ]`. Each becomes a row: first cell is a literal `text` of `label`, remaining cells are `template`, scoped under `name[key]`. Publishing needs each `key`, unique within the table. |
| `template` | array | The shared row template. Child `name`s are row-relative. |
| `header` | array | Optional. Rendered once on the tracks. A child may carry `col` to pin it over a column. |
| `label_roll` | object | Optional. A `roll` (§9.3) applied to every generated row label. `${$row.*}` resolves per row, and the reason defaults to the row's label. |

`content` is not allowed on a `template_grid`. `label_roll` is allowed only on a
`template_grid`.

```jsonc
{
  "type": "template_grid",
  "name": "stats",
  "items": [
    { "key": "str", "label": "Strength" },
    { "key": "dex", "label": "Dexterity" },
    { "key": "con", "label": "Constitution" }
  ],
  "header": [ { "type": "text", "text": "Save Prof?", "col": 4 } ],
  "template": [
    { "type": "input", "name": "score", "maxlength": 2, "default": 10 },
    { "type": "text", "name": "mod", "format": "signed", "formula": {
      "op": "floor", "args": [ { "op": "/", "args": [
        { "op": "-", "args": [ { "ref": "$row.score" }, 10 ] }, 2 ] } ] } },
    { "type": "checkbox", "name": "save_prof" }
  ]
}
```

#### `grid` — `content`

`content` is an optional leading `grid_header`, then one `grid_row` per row.
`items`, `template`, and a top-level `header` are not allowed on a `grid`; the
header is a `grid_header` node inside `content`.

- `grid_row` — `{ "key", "content": [ ...cells ] }`. The row label is just an
  ordinary first cell you write (`label` or `text`). Accepts `class`. The `key`
  is required: a non-empty string, unique among the rows of its grid. Publishing
  rejects a row with a missing, non-string, blank, or repeated `key`.
- `grid_header` — `{ "content": [ ...cells ] }`. Rendered once on the tracks.
  Each child may carry `col`.

```jsonc
{
  "type": "grid",
  "name": "defenses",
  "content": [
    { "type": "grid_header", "content": [
      { "type": "text", "text": "" },
      { "type": "text", "text": "Value" }
    ] },
    { "type": "grid_row", "key": "ac", "content": [
      { "type": "text", "text": "Armour Class" },
      { "type": "input", "name": "value" }
    ] },
    { "type": "grid_row", "key": "fort", "content": [
      { "type": "text", "text": "Fortitude" },
      { "type": "input", "name": "value" }
    ] }
  ]
}
```

### 5.4 `template_grid` / `grid` vs. `repeater` vs. `loop`

| | Row count | Per-row value scope |
|---|---|---|
| `repeater` | Runtime (user add/remove) | Yes — array entries |
| `template_grid` | Fixed by author (`items`) | Yes — object keyed by `key` |
| `grid` | Fixed by author (`grid_row`s) | Yes — object keyed by `key` |
| `loop` | Fixed by author (or a formula) | **No** — see §6 |

### 5.5 Alignment in tables

In a table (`template_grid`, `grid`, or a `repeater` that is one, §5.1), each
cell is aligned by what the template puts in it, whatever value it holds, the same in
edit and display mode. You don't need any styling for this.

| Cell | Alignment |
|---|---|
| Anything in the first column | left |
| Text `input`, `textarea` | left |
| Whole number `input`, computed `text`, `checkbox`, `select` | centered |
| Literal `text` | centered |
| `button`, `collapsible-toggle`, `collapsible` | unchanged by this rule |

A `group` cell is aligned like the one control or computed `text` it holds. With
its own `label`, or with several of them, it stays left.

A header is aligned like the column under it. In a `grid`, whose rows can differ,
a header is centered only when every row with a cell in that column centers it. A
header over no cell stays left.

A `text-align` of your own wins over all of this, whether it is on the cell, the
header cell, a `grid_header` or `grid_row`, or comes from a `class` or
`row_class` bundle (§8.3).

### 5.6 Automatic column widths

A table without a valid `columns` (a `template_grid`, a `grid`, or a `repeater`
with `row_layout: "table"`) sizes each column by what the template puts in it.
You don't need `columns` unless you want particular widths, or two separate
tables to line up with each other.

| Cell | Width |
|---|---|
| Literal `text` or `label` in the first column | the longest one, up to `11rem` (or `--char-sheet-label-col` where you set it, §8.2), then it wraps |
| Text `input`, `textarea` | a share of the leftover space, at least `7rem` (`15rem` for `richtext`) |
| Whole number `input` | its width from `maxlength` (§4.1), widened to the header's longest word |
| `input`, `select`, or computed `text` with a `size` | that size; `full` shares the leftover space like a text `input` |
| `checkbox` | the box, widened to the header's longest word |
| Computed `text`, other literal `text` or `label` | its content, up to `10rem` before it wraps |
| `select` | its control, which fits the longest option, or in display mode the chosen text; up to `10rem` (a longer choice is cut off with an ellipsis). The control doesn't shrink below this, so a crowded table scrolls instead, except on a sheet 37.5rem or narrower, where it shrinks to as little as `4rem` |
| `button`, `collapsible-toggle` | its text |
| `group` with one field and no `label` of its own | as that field |
| `group` with its own `label`, or several fields | wide enough for all of it, sharing leftover space if it holds a text field |
| Anything else (a nested `section`, list, or table) | a share of the leftover space, at least `10rem` |

`collapsible` takes no column. Where a `grid`'s rows differ, a column takes the
width of the cell that needs the most room, and a text field beats everything
else. The rules come from the template alone, and the browser fits them to what
is on the page, so a column sized to its content can differ between edit and
display mode. Widths don't depend on whether the page can take rolls: a column
with a `roll` (§9.3) whose icon follows the text always leaves room for it. With no column that shares the leftover
space, the table sits at the left. On a narrow screen text fields stay at their
minimum and the table scrolls sideways inside its own box (§8.5).

---

## 6. Presentational repetition — `loop`

Repeats its `content` template. **Presentational only:** a `loop` adds no value
scope, so a bound or computed field inside a loop writes **one shared key** every
iteration. Use a `template_grid` or `grid` when each iteration needs its own values; use `loop` for
segmented visuals (clocks, tracks, wound rows) and click-to-set patterns.

Two forms, discriminated by `items`:

| Key | Type | Notes |
|---|---|---|
| `items` | array | Explicit form: one iteration per entry. Each entry's own keys resolve as `$item.<key>` refs in the body (e.g. `{ "ref": "$item.label" }`). Excludes `count`. |
| `count` | number \| expression | Compact form: iteration count — a literal integer, or a formula over the enclosing scope. Floored, clamped to 200. Excludes `items`. |
| `content` | array | The template, rendered once per iteration. |

The body can read `$index` — the 0-based iteration number — as a ref:
`{ "ref": "$index" }`. Setting both `items` and `count` ignores `count`; setting
neither renders nothing.

A `loop` has no wrapper of its own — its `class` / `styles` / `class_when` /
`style_when` apply to **each iteration**. Wrap it in a `section` / `group` /
`list` for layout. Inside a `list`, each iteration is an `<li>`.

```jsonc
{
  "type": "list",
  "variant": "ordered",
  "content": [
    {
      "type": "loop",
      "count": 5,
      "style_when": [
        { "when": { "op": "<=", "args": [
            { "op": "+", "args": [ { "ref": "$index" }, 1 ] },
            { "ref": "wounds_taken" }
          ] },
          "styles": { "color": "light-dark(#b5342a, #ff8a75)" } }
      ],
      "content": [ { "type": "text", "text": "Dramatic Wound" } ]
    }
  ]
}
```

---

## 7. Formulas (expression trees)

A formula is a small **expression tree** saved as JSON. It appears in: computed
`text` (`formula`), `class_when` / `style_when` conditions (`when`), a `loop`'s
`count`, and a `button`'s `on_click.to`. In the Code tab you write the tree; the
visual builder also takes a computed field's formula and a `style_when`
condition as text (§7.1).

### 7.1 Node forms

```
Expr :=
  | number                          e.g. 10, -2, 1.5
  | boolean                         true / false
  | { "ref": "<path>" }             read a field's value by ref path (§7.2)
  | { "op": "<name>", "args": [ Expr, ... ] }
```

**Text form.** The visual builder's **Formula** and **When** (§7.5) boxes read
and show the same tree as text. The text is never stored, so
`floor((score - 10) / 2)` is saved as
`{ "op": "floor", "args": [ { "op": "/", "args": [ ... ] } ] }`.

| Piece | Form |
|---|---|
| Values | `10`, `1.5`, `-2`, `true`, `false` |
| Fields | bare refs (§7.2): `hp`, `stats.str.mod`, `levels.1.slots`, `$row.score`, `$item.sides`, `$index`, `stats.$($row.stat).mod` |
| Operators, loosest first | `\|\|`; `&&`; `==` `!=` `<` `<=` `>` `>=`; `+` `-`; `*` `/` `%`; unary `-` (`neg`) and `!` |
| Functions | `if(test, then, else)`, `floor`, `ceil`, `round`, `abs`, `min`, `max`, `clamp(value, low, high)`, `sum` |

- Parentheses group. `a + b + c` becomes two nested `+` nodes.
- A single `=` is read as `==`. Comparisons don't chain: write
  `1 < x && x < 5`, not `1 < x < 5`.
- A function name counts as one only before `(`, so a field may still be called
  `floor`.

### 7.2 References

A ref is a dotted **path** of field `name`s and grid row `key`s, following the
value document's nesting (§1.4). Each segment follows the naming rule in §1.4,
which publishing enforces: a field `name` can't hold a hyphen or start with a
digit, while a row `key` can start with one.

- `{ "ref": "harm" }` — the root-level field `harm`. A path always starts at the
  **template root**, even inside a repeater/grid row — a single name is *not* looked
  up in the row you're in.
- `{ "ref": "stats.str.mod" }` — the `mod` field of the `str` row of the `stats`
  grid.
- `{ "ref": "$row.score" }` — the `score` field of the repeater/grid row the
  formula sits in. May continue into a grid nested in that row
  (`$row.skills.stealth.bonus`). Only valid inside a row — a repeater's or
  grid's `header` is outside its rows.
- `{ "ref": "$item.label" }` — the `label` key of the nearest `loop`'s current
  `items` entry (§5.4). Only valid inside an `items` loop, and at least one
  entry must have that key.
- `{ "ref": "$index" }` — the nearest enclosing `loop`'s 0-based iteration index.
  Only valid inside a loop (a loop's own `class_when` / `style_when` count as
  inside it; its `count` formula does not).

A path must end on a single field. A path to a whole grid or grid row, into a
repeater's rows (from outside the row — use `$row` inside it), or to a name
that doesn't exist doesn't resolve. Paths use `name`s, never the ids values are
stored under; if you rename a field by editing the JSON, update the refs to it
yourself (the visual builder's own renames do this for you).

**Dynamic segments.** Any segment of a path can be `$(<ref>)`: the inner ref is
read first, and its value is used as that segment's name. It's how a row picks
which field to read:

```json
{ "type": "select", "name": "stat", "values": ["str", "dex", "con"] },
{ "type": "text", "name": "bonus", "formula": { "ref": "stats.$($row.stat).mod" } }
```

When the row's `stat` is `dex`, the ref reads `stats.dex.mod`. The `$(…)` must
be a whole segment (`stats.$($row.stat).mod`, not `stats.x$($row.stat)`), can't
be nested, and doesn't work in an `$item.…` ref. The inner ref must point at a
`select` (its option values should be names), an `input` / `textarea`, or a
loop's `$item.<key>`; a value that doesn't name anything (including a blank
select) reads as `0`. A whole number field (`value_type: "int"`, §4.1) works
too, naming a row by its digits: with `level` at `1`,
`levels.$(level).slots` reads `levels.1.slots`. A loop's `$item.<key>` should
hold strings (`"1"`, not `1`), since publishing only checks those.

Publishing checks a dynamic ref with **every** value a `select` or a loop's
`items` can give it (blank options aside), so each option must be a name in the
spot the `$(…)` sits in. A ref whose `$(…)` segments combine into more than
10,000 paths is rejected. An `input`'s value can be anything, so only the part
of the path before it is checked.

**Publishing checks every ref.** A draft with a ref that doesn't resolve — in a
formula, a `class_when` / `style_when`, a loop `count`, or a button's `on_click`
— can't be published; the error names the ref, where it is, and why. Drafts
themselves save regardless, and while previewing a draft an unresolved ref just
reads as `0` (§7.4).

**Publishing also checks every formula's shape.** Each node must be a number, a
boolean, a ref, or a known `op` with the number of `args` in §7.3. So `a + b + c`
is written as two nested `+` nodes, not one with three args. A draft with a
malformed formula can still be saved.

### 7.3 Operators

| Category | `op` values | Arity |
|---|---|---|
| Arithmetic | `+` `-` `*` `/` `%` | 2 |
| Negate | `neg` | 1 |
| Compare (→ boolean) | `==` `!=` `<` `<=` `>` `>=` | 2 |
| Logical (→ boolean) | `&&` `\|\|` | 2 |
| Not | `!` | 1 |
| Conditional | `if` — `if(cond, then, else)` | 3 |
| Rounding | `floor` `ceil` `round` `abs` | 1 |
| Multi-arg | `min` `max` | 1+ |
| `clamp` — `clamp(value, lo, hi)` | | 3 |
| `sum` | | 0+ |

### 7.4 Coercion (lenient by design)

- A ref that is missing, empty, or non-numeric → `0`.
- So formulas work only with numbers and checkboxes. Text that reads as a number
  (`"3"`) counts as that number, but other text, such as a `select` set to
  `Wizard`, reads as `0`, and there's no way to compare it with a word.
- Booleans act as `0` / `1` in arithmetic, and as themselves in conditionals.
- Division / modulo by zero → `0`.
- A truthy check treats `0` and `NaN` as false, everything else true.

A **malformed tree** (unknown `op`, wrong arg count, a node that is neither
literal/ref/op) is the only error case. In a computed field it yields `0`; in a
`when` condition it counts as false; in `on_click.to` the click becomes a no-op.
All are dev-console-warned.

### 7.5 `class_when` and `style_when`

Reactive visual state driven by values.

```jsonc
{
  "type": "input",
  "name": "score",
  "style_when": [
    { "when": { "op": ">=", "args": [ { "ref": "score" }, 16 ] },
      "styles": { "background-color": "light-dark(#e6f5e6, #1f4a2a)" } }
  ],
  "class_when": {
    "multiline": { "op": ">", "args": [ { "ref": "score" }, 20 ] }
  }
}
```

- `style_when` entries merge in order (later wins per property), layered on top
  of the static `styles`.
- `class_when` keys are class tokens (space-separated allowed) added while their
  formula is truthy. Each token is a short utility name prefixed with
  `char-sheet--` (§8.1) — bundle names are not resolved here, so a bundle name
  is prefixed like any other token and does nothing.
- Both re-evaluate whenever a referenced field changes.
- A `grid_row` and a `grid_header` ignore both keys. Put them on the cells
  instead.

**In the visual builder**, **Settings** has a **Conditional styles** list that
edits `style_when` (`class_when` is edited in the Code tab only):

- **Add rule** starts one that always applies (`"when": true`) with no styles.
  Rules can be moved up and down and removed; removing the last one removes the
  key.
- **When** is the condition as text (§7.1), such as `score >= 16`, with
  **Insert field** and the syntax help. Unlike a calculated field's formula, it
  may read the element's own field, and a `loop`'s rules may read `$index` and
  `$item.…`. A name that isn't a field is saved with a warning.
- **CSS styles** takes the same `property: value; …` text as the block's own
  styles box, and an emptied box saves `"styles": {}`.
- The canvas shows rules as they apply to default values. Use **Preview** to try
  other values.

A `style_when` the list can't show (a condition that can't be written as text, or
styles the box can't hold) is edited in the Code tab as a whole.

---

## 8. Styling

### 8.1 Utility classes (`class`)

Write short tokens in `class`; the renderer prefixes each with `char-sheet--`
(`stacked` becomes `char-sheet--stacked` in the DOM). These are the available
tokens:

| Token | Use |
|---|---|
| `stacked` | Put a `group`'s label above, with everything in it stacked (§2.2). |
| `inline` | Put a `group`'s label beside the control, including side by side (§2.2). |
| `centered` | Where the label is above: center it and the control or value under it. |
| `plain` | Draw no box around a `group`'s number where the sheet is read (§2.2). |
| `boxed` | Draw a border, padding, and rounded corners around a `section` (sections are borderless by default). |
| `multiline` | Preserve newlines in a display-mode value. |

Tokens are resolved in this order: a token that names a `classes` bundle
(§8.3) expands to that bundle's inline styles and is never prefixed, so a
bundle named like a utility (say `stacked`) wins over it. Every other token is
prefixed. A prefixed token with no rule in `char-sheet.css` is inert (a
misspelling does nothing, with no warning). A token with characters outside
lowercase letters, digits, `-`, and `_` is dropped with a dev warning. Because
of the prefix, a token can never reach a global or app class, and the internal
styling the components apply to themselves isn't authorable (§13).

`row_class` (on `repeater`, `template_grid`, and `grid`) and `add_class` (on
`repeater`) resolve tokens the same way, bundles included. `class_when` keys
(§7.5) are always prefixed and can't name a bundle; use `style_when` for
conditional styles.

### 8.2 Inline `styles` allowlist

`styles` is authored kebab-case, like CSS, but only these properties are
accepted and each value is format-checked. Anything unlisted or malformed is
dropped (dev-warned), never sent to the DOM.

| Property | Accepted values |
|---|---|
| `position` | `absolute` \| `relative` |
| `left` `right` `top` `bottom` | a length: `<n>px`/`rem`/`em`/`%`/`ch`/`vh`/`vw`/`ex`, or `0` |
| `width` `height` | a length, or `auto` |
| `padding` | 1–4 space-separated lengths |
| `margin` | 1–4 space-separated lengths (each may be `auto`) |
| `font-size` | a non-negative `<n>px`/`rem`/`em`/`%`, or `0` |
| `font-weight` | `normal` \| `bold` \| `bolder` \| `lighter` \| `100`–`900` in hundreds |
| `font-style` | `normal` \| `italic` \| `oblique` |
| `text-align` | `left` \| `right` \| `center` \| `justify` \| `start` \| `end` |
| `background-color` `color` `border-color` | `#rgb`–`#rrggbbaa` hex, `rgb()/rgba()`, `hsl()/hsla()`, a bare CSS color name, or `light-dark(<light>, <dark>)` with two of those. `border-color` takes 1–4 space-separated colors. **No `var()` / `oklch()`.** |
| `background-image` | `url(...)` — **https:// or a root-relative `/path` only**. No `data:` / other schemes, no protocol-relative `//host` URLs, and no backslashes or spaces in the URL. |
| `background-size` | 1–2 tokens of `cover` \| `contain` \| `auto` \| length |
| `background-position` | 1–2 tokens of `left` \| `right` \| `center` \| `top` \| `bottom` \| length |
| `background-repeat` | `repeat` \| `repeat-x` \| `repeat-y` \| `no-repeat` \| `space` \| `round` |
| `border-width` `border-radius` | 1–4 space-separated lengths |
| `border-style` | 1–4 tokens of `none`/`solid`/`dashed`/`dotted`/`double`/`groove`/`ridge`/`inset`/`outset` |
| `--char-sheet-label-col` | a non-negative length: `<n>px`/`rem`/`em`, or `0` (no `%`). The width of the label column for the element's descendants. |

Notes:

- Text is dark in the site's light theme and light in its dark theme, but a
  plain color stays the same in both. A pale `background-color` alone makes
  text unreadable in the dark theme, and a dark `color` alone does the same. Use
  `light-dark()` to give each theme its own color, such as
  `"background-color": "light-dark(#e6f5e6, #1f4a2a)"`, or set both
  `background-color` and `color`.
- `--char-sheet-label-col` is the one custom property a template may set. It
  inherits, so put it on the `section` whose groups and grids
  should share a different label width; the nearest ancestor's value wins, and
  `grid` `columns` that reference `var(--char-sheet-label-col)` follow it. It
  is `8rem` unless set. Row labels in automatic tables (§5.6) may be as wide as
  `11rem`, or as this where you set it. A value of yours also beats the
  narrow-container `7rem` default for that subtree.

  ```jsonc
  { "type": "section", "styles": { "--char-sheet-label-col": "6rem" }, "content": [
    { "type": "group", "content": [
      { "type": "label", "text": "Level" },
      { "type": "input", "name": "level", "size": "xs" }
    ] }
  ] }
  ```

- Font properties and `text-align` set on a container only partly reach its
  children: a `group`'s label and a `header` keep their own font size, and
  outside tables text boxes keep their own alignment. Set those on the element
  itself. `text-align` has no visible effect on a box only as wide as its content
  (a `button`, a `collapsible-toggle`, or, outside tables, a computed `text` with
  no `size`). In a table it replaces the default alignment (§5.5), text boxes
  included.
- `z-index` is not settable. Setting `position: "absolute"` automatically stamps
  `z-index: 5` — enough to overlay fields on a `background-image` without manual
  stacking fights.
- Per-property precedence: `classes` bundle (earlier token) < `classes` bundle
  (later token) < the element's own `styles` < active `style_when` entries.

### 8.3 Reusable bundles (`classes`)

Define named `styles` bundles at the top of the schema; reference one (or
several, space-separated) by putting the name in an element's `class`, or in
`row_class` / `add_class`. On a `grid`, a `grid_row`'s own `class` and `styles`
beat the grid's `row_class`, property by property.

```jsonc
{
  "classes": {
    "bubble": {
      "position": "absolute",
      "width": "30px", "height": "30px",
      "border-radius": "15px",
      "border-width": "2px", "border-style": "solid", "border-color": "#8b3a3a"
    }
  },
  "elements": [
    { "type": "checkbox", "name": "wound_1", "class": "bubble",
      "styles": { "top": "104px", "left": "9px" } }
  ]
}
```

A bundle is the same allowlist as `styles` — inline style only, no selectors,
pseudo-classes, or media queries.

### 8.4 Grid track lists (`columns`)

On `template_grid`, `grid`, and `repeater`, `columns` is an **array where each entry is one whole
track token** (not a space-separated string). Each entry is validated against a
closed vocabulary; a bad entry is dropped (dev-warned).

Allowed per entry:

- a non-negative length (`3rem`, `120px`, `0`)
- `<n>fr` (`1fr`, `2.5fr`)
- `auto` \| `min-content` \| `max-content`
- `var(--char-sheet-*)` — notably `var(--char-sheet-label-col)`, the shared
  label-column width (default `8rem`) that `group`s also use, so a stack
  of grids and groups lines up. `var(--char-sheet-table-label-col)` is the cap
  on row labels in automatic tables (§5.6)
- `minmax(<size>, <size>)`
- `fit-content(<length or --char-sheet var>)`: the content's width, up to that
  limit
- `repeat(<1–50 | auto-fill | auto-fit>, <size|minmax> ...)`

`calc()` and nested `repeat()` are rejected.

```jsonc
"columns": [ "var(--char-sheet-label-col)", "3rem", "2.5rem", "max-content" ]
```

`columns` replaces the automatic widths (§5.6) entirely, including the room they
leave for a roll icon.

### 8.5 Narrow sheets (container queries)

The sheet adapts to the width of **its own box**, not the browser window, so it
behaves the same on a full page, in the narrow game-bar panel, and on a phone.

- A horizontal `section` wraps its items onto the next line whenever the
  available width runs out (§2.4).
- At 52.25rem (836px) or narrower, side-by-side sections with header bars stack
  into one column (§2.4).
- At 37.5rem (600px) or narrower, `--char-sheet-label-col` shrinks to `7rem`
  (unless an element sets its own, §8.2), content below header bars loses its
  margins (§3.1),
  groups in a column wrap their label above the control (except `inline` ones,
  and those whose only control or value is a whole number `input`, a
  `checkbox`, or a computed `text`), and
  `template_grid` / `grid` / `repeater` tables scroll inside their own box instead of widening the
  page. In a table with automatic widths (§5.6), a crowded table also wraps its
  row labels as narrow as their longest word before it starts to scroll.

---

## 9. Interaction

### 9.1 `button`

A button with one declarative `on_click`. Carries no value of its own. Inert in
display mode.

| Key | Type | Notes |
|---|---|---|
| `label` | string | Required. Button text (may be `""` for a bare segment). |
| `on_click` | object | Required. One of the two shapes below. |

**`{ "set": "<ref path>", "to": <formula> }`** — write one scalar field, named by
a ref path exactly like a formula ref (§7.2): `"harm"` for a root-level field,
`"$row.used"` for a field in the button's own repeater/grid row. The schema's
only "an element changes another element's value" interaction, and the basis of
clocks / stress tracks. `to` is evaluated at click time, so it can read
`$index`, the target's current value, and any other field. `set` must name a
field — `$index` / `$item.<key>` can't be set — and publishing rejects a `set` path
that doesn't resolve (in an unpublished draft it makes the click a no-op,
dev-console-warned).

```jsonc
{ "type": "button", "label": "Reset", "on_click": { "set": "harm", "to": 0 } }
```

**`{ "row": "add" | "remove" }`** — add / remove a row of the enclosing
`repeater`. Valid only inside a repeater's row template; see §5.2 for placement
and `min` / `max` gating.

```jsonc
{ "type": "button", "label": "[ Add Row ]", "on_click": { "row": "add" } }
```

**Clock / track pattern** — a `loop` of buttons, each setting a shared counter to
its 1-based position, with `style_when` filling every segment at or below it:

```jsonc
{
  "type": "loop",
  "count": 6,
  "content": [
    {
      "type": "button",
      "label": "",
      "styles": {
        "width": "22px", "height": "22px", "border-radius": "11px",
        "border-width": "2px", "border-style": "solid", "border-color": "#8b3a3a",
        "background-color": "#ffffff"
      },
      "style_when": [
        { "when": { "op": "<=", "args": [
            { "op": "+", "args": [ { "ref": "$index" }, 1 ] },
            { "ref": "harm" }
          ] },
          "styles": { "background-color": "#b5342a", "border-color": "#b5342a" } }
      ],
      "on_click": {
        "set": "harm",
        "to": { "op": "if", "args": [
          { "op": "==", "args": [ { "ref": "harm" }, { "op": "+", "args": [ { "ref": "$index" }, 1 ] } ] },
          { "ref": "$index" },
          { "op": "+", "args": [ { "ref": "$index" }, 1 ] }
        ] }
      }
    }
  ]
}
```

(Clicking the current top segment clears back down to it; clicking any other
segment fills up to it.)

### 9.2 `collapsible` + `collapsible-toggle`

A region that shows/hides. The region has **no trigger of its own** — a separate
`collapsible-toggle` drives it by name, kept outside so it stays visible when
the region is closed.

`collapsible`:

| Key | Type | Notes |
|---|---|---|
| `name` | string | Required. The id a toggle points its `target` at. |
| `collapsed` | boolean | Optional. Start collapsed. Default `false` (open). |
| `content` | array | The hidden/shown content. |

`collapsible-toggle`:

| Key | Type | Notes |
|---|---|---|
| `target` | string | Required. The `name` of the `collapsible` it toggles. |
| `label` | string | Required. Button text. |

The two are matched within the **nearest disclosure scope**: one is minted at
the template root, and one per `repeater` / `template_grid` / `grid` row. So a `collapsible` named
`note` and its toggle can appear in every repeater row and each pair toggles
independently.

Directly inside a table row (a row of a `repeater` table (§5.1), a `grid_row`, or a
`template_grid`'s `template`), a `collapsible` takes no column. It spans the whole
row on its own line under the other cells, wherever you write it. Write it
**last**, so the tab order matches what people see.

**Empty regions are left out in display mode.** When every field in a
`collapsible` is empty, the region and the toggles that target it are hidden. In a
table or side-by-side row the hidden toggle keeps its space, so nothing else
moves. Edit mode and the builder always show both.

- Empty means unset or blank text, rich text with no text or media, an unchecked
  checkbox, or a repeater with no row holding a value. `0` is a value, and so is a
  `default` the player hasn't changed.
- Fields inside sections, groups, tables, and repeaters all count. In a table or
  repeater, literal `text` cells are treated as labels.
- A region is always shown if it holds a `live` field, no fields at all, or
  anything else worth reading: literal `text` outside a table (use a `label` for a
  field's name), a `header`, a computed `text`, a button that sets a value, a
  `loop`, or a `roll`.

```jsonc
{ "type": "section", "content": [
  { "type": "collapsible-toggle", "target": "gm_notes", "label": "GM Notes" },
  { "type": "collapsible", "name": "gm_notes", "collapsed": true, "content": [
    { "type": "group", "content": [
      { "type": "label", "text": "Secret" },
      { "type": "textarea", "name": "gm_notes_text", "rows": 3 }
    ] }
  ] }
] }
```

### 9.3 `roll` — rollable text, labels and rows

`text`, `label` and `group` elements can carry a `roll`. In **display mode** the
element gets a small dice icon; clicking the icon (or anywhere on the element)
hands the roll to the post composer, which **prefills** it — nothing ever rolls
by itself. `roll` does nothing in edit mode (no icon, no click; the builder's
Edit layout alone shows where the icon will sit), and nothing on a
page with no post composer to receive it (such as the character's own page): the
icon only appears where a roll can be taken, or where the page can say why it
can't (a thread with rolls turned off). A `group` with a `roll` makes the whole
row clickable; clicks on its inputs, buttons and links do their own thing
instead. A `template_grid` can carry a `label_roll` (same keys as below), which
makes every generated row label rollable.

| Key | Type | Notes |
|---|---|---|
| `dice` | string | Required. A dice template: dice text with `${ref}` placeholders, e.g. `"1d20+${str_mod}"`. See below. |
| `reason` | string | Optional. A template with the same `${ref}` syntax; a ref may read a **text** field (a missing or empty one adds nothing), e.g. `"${$row.name} check"`. Defaults to the element's own text (a group uses its first `label` / `text` child). Trimmed and cut to 100 characters. |
| `advantage` | boolean | Optional. Offers Advantage / Normal / Disadvantage when rolled (see below). |
| `mode` | `"new"` \| `"add"` | Optional. Default `"new"`. `"add"` asks the composer to append these dice to its latest unposted roll instead of starting a new one. |
| `icon` | object | Optional. `{ "x": "start"\|"middle"\|"end", "y": "start"\|"middle"\|"end" }`. Left out, the icon follows the text (a `group`: right edge, middle). See below. |

**Templates.** `${…}` holds a **ref path only** — anything a formula `ref` accepts
(`str_mod`, `$row.bonus`, `$index`, `$item.x`, dynamic `stats.$(pick).mod`). There
are no formulas inside `${}`: put arithmetic in a named computed `text` field
(§3.4) and reference it by name (`"1d20+${attack_bonus}"`). Each ref becomes an
integer: numbers are truncated, `true`/`false` are `1`/`0`, a missing or empty
value is `0`, numeric text (an `input`'s value) is parsed, and any other text is
an error (`${x} is 'abc', not a number`).

**Sign tidy-up.** After substitution, spaces are removed (except around `vs`,
which gets one on each side), `+-` and `-+` become
`-`, `--` and `++` become `+` (repeated until stable), a bare `+0` / `-0`
modifier term is dropped (not `+0d6`, and not the 0 in `10`), and a `+` at the
start of a group is dropped. So `"1d20+${mod}"` with `mod` = `-2` rolls `1d20-2`,
and with `mod` = `0` rolls `1d20`.

The result must be something the dice roller accepts: `NdS` / `dS` / `d%` terms
(1–100 dice in total across the whole roll, 2–1000 sides; `d%` is a d100), each
with optional suffixes (each at most once, in any order, case-insensitive):

| Suffix | Meaning | Example |
|---|---|---|
| `adv` / `dis` | advantage / disadvantage; only on a single d20, not with keep/drop | `d20adv` |
| `!` | explode: a max roll adds another die, chaining; a success target counts each die | `3d6!>=5` |
| `!!` | compound: like `!`, but a success target checks each chain's total once; not with `!` | `3d6!!>=8` |
| `rN` / `roN` | reroll while (`r`) or once (`ro`) a die matches; `N`, `=N`, `<N`, `<=N`, `>N`, `>=N`; can't match every face | `2d6r1`, `2d6ro<3` |
| `khN` / `klN` | keep the highest / lowest N (1 up to the term's dice) | `4d6kh3` |
| `dhN` / `dlN` | drop the highest / lowest N (leave at least 1 die) | `4d6dl1` |
| `=N` `<N` `<=N` `>N` `>=N` | success target: the term counts the dice that meet it (after keep/drop) | `6d10>=8` |
| `s` / `sd` | show the term's dice sorted low to high / high to low (totals don't change); not with `adv`/`dis` | `6d10s` |

Rerolls, explosions, keep/drop, and the success count apply in that order. The
terms are joined with `+` / `-`, with whole-number modifiers and
comma-separated groups (`1d8,1d6`).

**Targets.** A group may end with `vs N` to check its total: `1d20+5 vs 15`
succeeds on 15 or more and fails otherwise. With a success target it checks the
count (`5d10>=7 vs 3` needs three successes). `N` is one whole number, which may
be a ref (`"1d20+${str_mod} vs ${dc}"`); each group has its own target. To roll
under a number, use a success target such as `1d100<=45` instead.

If it isn't valid
(say `${n}d6` with `n` = `0`), the icon turns red and its tooltip says why — fix
the template or the value; the click does nothing. Publishing also checks the *shape* with every
`${…}` standing in as `2`, and that every ref resolves.

**Icon placement.** Without `icon`, a `text`, `label`, or `label_roll` icon sits
just after the text itself, wherever the text is aligned, and follows the last
word when the text wraps. A `group` has no one text, so its icon sits on the
middle of its right edge. Either way the icon takes no room: nothing moves to
make way for it, so it overhangs into the gap beside the element. A table with
automatic widths leaves that gap for you (§5.6). In a narrow column set by
`columns`, where the gap is narrower than the icon, it can reach the next cell;
widen the column or set `icon` there.

With at least one axis set, the icon's *center* sits on that point of the
element's box: `x` is the left edge (`start`), center (`middle`), or right edge
(`end`), and `y` is the top, middle, or bottom. A missing `x` is `start` and a
missing `y` is `middle`. `middle` / `middle` is not allowed.

The icon is faint until the row is hovered or focused (always visible on touch
screens); the whole element gets a dice cursor.

**Advantage.** With `"advantage": true` the dice must contain a single-die d20
term (`1d20` or `d20`) — checked at publish, and again with the real values. Rolling
opens a small Advantage / Normal / Disadvantage choice; the *first* d20 term
becomes `d20adv` (advantage) or `d20dis` (disadvantage), or stays as-is for
Normal. A d20 followed by a `vs` target still counts (`1d20 vs 15` becomes
`d20adv vs 15`). A d20 that already has a suffix (`d20adv`, `d20kh1`, `d20!`) doesn't
count as a single d20. If the built dice have no single d20 (say `${n}d20` with
`n` = `2`), the icon shows an error.

```jsonc
// Simplest: 1d20 + a modifier from another field.
{ "type": "text", "text": "Athletics",
  "roll": { "dice": "1d20+${str_mod}" } }

// Dice count from a field (arithmetic lives in a computed text named
// "sneak_dice"; the roll just references it).
{ "type": "label", "text": "Sneak Attack",
  "roll": { "dice": "${sneak_dice}d6", "reason": "Sneak attack" } }

// Die size from a field.
{ "type": "text", "text": "Hit die",
  "roll": { "dice": "1d${hit_die}" } }

// A repeater row: the whole row rolls, with the row's name in the reason.
{ "type": "repeater", "name": "attacks", "content": [
  { "type": "group",
    "roll": { "dice": "1d20+${$row.bonus}",
              "reason": "${$row.name} check",
              "advantage": true },
    "content": [
      { "type": "input", "name": "name" },
      { "type": "input", "name": "bonus", "maxlength": 3 }
    ] }
] }

// A template grid: every row label rolls, with the row's label as the reason
// ("Strength", "Dexterity", ...). `mod` is a computed field in the template.
{ "type": "template_grid", "name": "abilities",
  "items": [ { "key": "str", "label": "Strength" }, { "key": "dex", "label": "Dexterity" } ],
  "label_roll": { "dice": "1d20+${$row.mod}" },
  "template": [
    { "type": "input", "name": "score", "default": 10 },
    { "type": "text", "name": "mod", "format": "signed", "formula": {
      "op": "floor", "args": [ { "op": "/", "args": [
        { "op": "-", "args": [ { "ref": "$row.score" }, 10 ] }, 2 ] } ] } }
  ] }
```

Refs in `dice` and `reason` are checked at publish like any other ref (`$row.*`,
`$index`, `$item.*` work wherever they would in a formula).

---

## 10. Defaults and seeding

`default` (on `input`, `textarea`, `select`, `checkbox`) is used while nothing is
stored. In **edit mode**, on first mount, the default is also written into the
value document so an untouched-but-defaulted field still round-trips on save. An
explicit stored `null` or `""` is left alone. `select`'s `default` must match one
option's `value`; when set, the blank choice is not offered.

A computed `text` writes its result under `name` on every recompute (edit mode
only), so downstream formulas and the saved character can read it.

In **display mode** a missing default and a missing computed value are filled in
once before the sheet first renders, so a character that was never saved in edit
mode shows the same values that formulas, `style_when`, and `class_when` read.
Stored values always win. A computed `text` inside a `loop` is not filled this
way (it needs `$index` / `$item`).

---

## 11. Element quick reference

| `type` | Value? | Container? | Key required keys |
|---|---|---|---|
| `section` | — | yes (transparent) | `content`; optional `orient_children`, `width`, `grow` |
| `group` | — | yes (transparent) | `content` |
| `label` | — | — | `text` |
| `header` | — | — | `text`; optional `headerbar`, `margin_content` |
| `text` (literal) | — | — | `text` |
| `text` (computed) | writes `name` | — | `formula`, `name`; optional `size` |
| `input` | `name → string` | — | `name`; optional `size`, `autocomplete` |
| `textarea` | `name → string` (Tiptap JSON doc when `richtext`) | — | `name` |
| `select` | `name → string` | — | `name`, `values`; optional `size` |
| `checkbox` | `name → boolean` | — | `name` |
| `repeater` | `name → array` | yes | `name`, `content` |
| `template_grid` | `name → object` | yes | `name`, `items`, `template`; optional `header`, `label_roll` |
| `grid` | `name → object` | yes | `name`, `content` (`grid_header`, `grid_row`s) |
| `grid_row` | — | yes | `key`, `content` (grid-only) |
| `grid_header` | — | yes | `content` (grid-only) |
| `list` | — | yes (transparent) | `variant`, `content` |
| `loop` | — (no scope) | yes (transparent) | `content` + (`items` or `count`) |
| `button` | — | — | `label`, `on_click` (`{set,to}` or `{row}`) |
| `collapsible` | — | yes (transparent) | `name`, `content` |
| `collapsible-toggle` | — | — | `target`, `label` |

---

## 12. Worked example

A compact d20-style template: identity, an ability grid with live modifiers, a
skills repeater, a harm clock, and notes with a GM-only collapsible.

```jsonc
{
  "schema_version": 1,
  "elements": [
    {
      "type": "section",
      "class": "boxed",
      "content": [
        { "type": "header", "text": "Identity", "headerbar": true },
        { "type": "group", "content": [
          { "type": "label", "text": "Name" },
          { "type": "input", "name": "name" }
        ] },
        { "type": "group", "content": [
          { "type": "label", "text": "Ancestry" },
          { "type": "input", "name": "ancestry" }
        ] },
        { "type": "group", "content": [
          { "type": "label", "text": "Alignment" },
          { "type": "select", "name": "alignment", "default": "tn", "values": [
            { "value": "lg", "label": "Lawful Good" },
            { "value": "tn", "label": "True Neutral" },
            { "value": "ce", "label": "Chaotic Evil" }
          ] }
        ] }
      ]
    },

    {
      "type": "section",
      "class": "boxed",
      "content": [
        { "type": "header", "text": "Abilities" },
        {
          "type": "template_grid",
          "name": "abilities",
          "items": [
            { "key": "str", "label": "Strength" },
            { "key": "dex", "label": "Dexterity" },
            { "key": "con", "label": "Constitution" },
            { "key": "int", "label": "Intelligence" },
            { "key": "wis", "label": "Wisdom" },
            { "key": "cha", "label": "Charisma" }
          ],
          "header": [
            { "type": "text", "text": "Score", "col": 2 },
            { "type": "text", "text": "Mod", "col": 3 },
            { "type": "text", "text": "Save?", "col": 4 }
          ],
          "template": [
            { "type": "input", "name": "score", "maxlength": 2, "default": 10,
              "style_when": [
                { "when": { "op": ">=", "args": [ { "ref": "$row.score" }, 16 ] },
                  "styles": { "background-color": "light-dark(#e6f5e6, #1f4a2a)" } }
              ] },
            { "type": "text", "name": "mod", "format": "signed",
              "formula": { "op": "floor", "args": [
                { "op": "/", "args": [
                  { "op": "-", "args": [ { "ref": "$row.score" }, 10 ] }, 2 ] } ] },
              "style_when": [
                { "when": { "op": "<", "args": [ { "ref": "$row.mod" }, 0 ] },
                  "styles": { "color": "light-dark(#b5342a, #ff8a75)" } }
              ] },
            { "type": "checkbox", "name": "save_prof" }
          ]
        }
      ]
    },

    {
      "type": "section",
      "class": "boxed",
      "content": [
        { "type": "header", "text": "Skills" },
        {
          "type": "repeater",
          "name": "skills",
          "row_layout": "table",
          "header": [
            { "type": "text", "text": "Skill" },
            { "type": "text", "text": "Bonus" }
          ],
          "add_label": "[ Add Skill ]",
          "content": [
            { "type": "group", "content": [ { "type": "input", "name": "skill" } ] },
            { "type": "group", "content": [ { "type": "input", "name": "bonus", "maxlength": 3 } ] }
          ]
        }
      ]
    },

    {
      "type": "section",
      "class": "boxed",
      "content": [
        { "type": "header", "text": "Harm" },
        { "type": "group", "content": [
          {
            "type": "loop",
            "count": 6,
            "content": [
              {
                "type": "button",
                "label": "",
                "styles": {
                  "width": "22px", "height": "22px", "border-radius": "11px",
                  "border-width": "2px", "border-style": "solid",
                  "border-color": "#8b3a3a", "background-color": "#ffffff"
                },
                "style_when": [
                  { "when": { "op": "<=", "args": [
                      { "op": "+", "args": [ { "ref": "$index" }, 1 ] },
                      { "ref": "harm" } ] },
                    "styles": { "background-color": "#b5342a", "border-color": "#b5342a" } }
                ],
                "on_click": {
                  "set": "harm",
                  "to": { "op": "if", "args": [
                    { "op": "==", "args": [ { "ref": "harm" },
                      { "op": "+", "args": [ { "ref": "$index" }, 1 ] } ] },
                    { "ref": "$index" },
                    { "op": "+", "args": [ { "ref": "$index" }, 1 ] }
                  ] }
                }
              }
            ]
          }
        ] },
        { "type": "group", "content": [
          { "type": "label", "text": "Harm" },
          { "type": "input", "name": "harm", "value_type": "int", "default": 0, "size": "xs" },
          { "type": "button", "label": "Reset", "on_click": { "set": "harm", "to": 0 } }
        ] }
      ]
    },

    {
      "type": "section",
      "class": "boxed",
      "content": [
        { "type": "header", "text": "Notes" },
        { "type": "group", "content": [
          { "type": "label", "text": "Player Notes" },
          { "type": "textarea", "name": "notes", "rows": 4 }
        ] },
        { "type": "collapsible-toggle", "target": "gm", "label": "GM Notes" },
        { "type": "collapsible", "name": "gm", "collapsed": true, "content": [
          { "type": "group", "content": [
            { "type": "label", "text": "Secret" },
            { "type": "textarea", "name": "gm_notes", "rows": 3 }
          ] }
        ] }
      ]
    }
  ]
}
```

Resulting value document (after some editing):

```jsonc
{
  "name": "Vex",
  "ancestry": "Elf",
  "alignment": "tn",
  "abilities": {
    "str": { "score": "12", "mod": 1, "save_prof": false },
    "dex": { "score": "17", "mod": 3, "save_prof": true }
    // con, int, wis, cha ...
  },
  "skills": [
    { "skill": "Stealth", "bonus": "+7" },
    { "skill": "Arcana", "bonus": "+4" }
  ],
  "harm": 2,
  "notes": "Owes the guild a favour.",
  "gm_notes": "Secretly the baron's heir."
}
```

---

## 13. Appendix: authorable classes

Only the classes below can be reached from template JSON. You name each by its
short token in `class` (§8.1); the renderer prefixes it with `char-sheet--`.

| Token | Class in the DOM | Effect |
|---|---|---|
| `stacked` | `char-sheet--stacked` | Switches a `group` to a column: label above the control, label not pinned to the label column. |
| `inline` | `char-sheet--inline` | Keeps a `group`'s label beside the control, side by side and on narrow sheets. |
| `centered` | `char-sheet--centered` | Where a `group`'s label is above: centers the label and the control or value horizontally. |
| `boxed` | `char-sheet--boxed` | Border, `0.75rem` padding, and rounded corners (for a `section`). |
| `multiline` | `char-sheet--multiline` | `white-space: pre-wrap`, so newlines survive in a display-mode value. |

The structural styling the components apply to themselves (layout, spacing,
control sizing, the repeater and grid tracks, the collapsible transition, and
roll icons) is internal. Its class names are generated and change between
builds, so it isn't authorable and nothing about it is stable. The documented
hooks for adjusting layout are the `size`, `columns`, `row_layout`, `width`, and
`grow` keys, the inline `styles` allowlist (§8.2), and the `--char-sheet-*`
custom properties listed there.
