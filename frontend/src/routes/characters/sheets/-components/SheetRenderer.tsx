import {
	type ComponentType,
	type CSSProperties,
	cloneElement,
	type ReactElement,
	useRef,
} from "react";
import "./char-sheet.css";
import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { Collapsible } from "./Collapsible";
import { CollapsibleToggle } from "./CollapsibleToggle";
import { Column } from "./Column";
import styles from "./char-sheet.module.css";
import { CollapsibleScopeProvider } from "./collapsible-scope";
import { completeDisplayValues } from "./display-values";
import { Grid, type GridHeader, type GridRow } from "./Grid";
import { Group } from "./Group";
import { Header } from "./Header";
import { Input } from "./Input";
import { Label } from "./Label";
import { List } from "./List";
import { Loop } from "./Loop";
import { Repeater } from "./Repeater";
import { Row } from "./Row";
import { type OnRoll, RollBlockedContext, RollContext } from "./roll-context";
import { Section } from "./Section";
import { Select } from "./Select";
import { RootScopeProvider, useSheetMode, useSheetStore } from "./sheet-values";
import {
	prefixClassTokens,
	resolveElementStyles,
	resolveOrient,
	validateColumnGrow,
	validateColumns,
	validateColumnWidth,
} from "./style-allowlist";
import { Text } from "./Text";
import { Textarea } from "./Textarea";
import type {
	BaseElement,
	GridElement,
	GridRowElement,
	SheetElement,
	SheetSchema,
	StyleBundle,
} from "./types";
import { WhenStyled } from "./when-styling";

type StyleBundles = Record<string, StyleBundle> | undefined;

// Components receive the node's remaining keys as props (`class` as
// `className`); `content` output arrives as `children`.
// biome-ignore lint/suspicious/noExplicitAny: registry is heterogeneous by design
const REGISTRY: Record<string, ComponentType<any>> = {
	label: Label,
	input: Input,
	textarea: Textarea,
	text: Text,
	list: List,
	header: Header,
	checkbox: Checkbox,
	select: Select,
	button: Button,
	collapsible: Collapsible,
	"collapsible-toggle": CollapsibleToggle,
};

/**
 * Keys the renderer consumes itself and does not forward to components. `col` is
 * layout metadata read by `grid` off its header cells; `attach_label` is read
 * here to wire a `group`'s label. Neither is ever a component prop.
 */
const RESERVED_KEYS = new Set([
	"type",
	"id",
	"content",
	"class",
	"styles",
	"class_when",
	"style_when",
	"col",
	"attach_label",
]);

/**
 * Shared by the `REGISTRY` path and the manually wired containers. `bundles` is
 * the schema's `classes` map; `path` is for DEV warnings.
 */
function commonDomProps(
	node: BaseElement,
	path: string,
	bundles: StyleBundles,
): { className?: string; style?: CSSProperties } {
	const { className, style } = resolveElementStyles(
		node.class,
		node.styles,
		bundles,
		path,
	);
	const props: { className?: string; style?: CSSProperties } = {};
	if (className != null) props.className = className;
	if (style != null) props.style = style;
	return props;
}

/**
 * Prefixes a container's row / add-control class string the way
 * `resolveElementStyles` does for `class`, dropping malformed tokens.
 */
function sanitizeClassAttr(
	raw: string | undefined,
	context: string,
): string | undefined {
	if (raw == null) return undefined;
	const kept = prefixClassTokens([raw], context);
	return kept.length > 0 ? kept.join(" ") : undefined;
}

/**
 * `base` is the static `className` / `style` from `commonDomProps`; the
 * conditional set layers on top.
 */
function maybeWrapWhen(
	node: BaseElement,
	context: string,
	base: { className?: string; style?: CSSProperties },
	key: string,
	element: ReactElement,
): ReactElement {
	if (node.class_when == null && node.style_when == null) return element;
	return (
		<WhenStyled
			key={key}
			classWhen={node.class_when}
			styleWhen={node.style_when}
			base={base}
			context={context}
		>
			{(merged) => cloneElement(element, merged)}
		</WhenStyled>
	);
}

/**
 * The bound-control types that can own a `group`'s label id — i.e. that render a
 * real labelable element for a `<label htmlFor>` to point at. A computed `text`
 * is deliberately absent: it's a read-only `<span>`, so a label sitting beside it
 * is a plain literal `text` block, not a semantic `<label>`.
 */
const LABEL_TARGET_TYPES = new Set(["input", "textarea", "select", "checkbox"]);

/**
 * The `name` of the control a `group`'s `label`(s) should wire to: the one
 * flagged `attach_label`, else the sole bound control, else undefined (labels
 * render unassociated).
 */
function groupLabelTarget(content: SheetElement[]): string | undefined {
	const named = content.filter(
		(c): c is SheetElement & { name: string } =>
			typeof (c as { name?: unknown }).name === "string",
	);
	const explicit = named.find(
		(c) => (c as { attach_label?: unknown }).attach_label === true,
	);
	if (explicit) return explicit.name;
	const bound = named.filter((c) => LABEL_TARGET_TYPES.has(c.type));
	return bound.length === 1 ? bound[0].name : undefined;
}

function groupRollReason(content: SheetElement[]): string {
	for (const child of content) {
		if ((child.type === "label" || child.type === "text") && child.text) {
			return child.text;
		}
	}
	return "";
}

/**
 * Flattens a `grid`'s two authoring forms into one header + row list for `Grid`.
 * Compact (`items` + `row`) synthesises a leading literal `text` label cell per
 * row; explicit (`content`) reads `grid_header` / `grid_row` straight through.
 */
function normalizeGrid(node: GridElement): {
	header?: GridHeader;
	rows: GridRow[];
} {
	if (node.items != null && node.content != null && import.meta.env.DEV) {
		console.warn(
			`[sheet] grid "${node.name}": both "items" and "content" set; ignoring "content"`,
		);
	}

	if (node.items != null) {
		const rowTemplate = node.row ?? [];
		return {
			header:
				node.header != null && node.header.length > 0
					? { cells: node.header }
					: undefined,
			rows: node.items.map((item) => ({
				key: item.key,
				storeKey: item.id || item.key,
				template: rowTemplate,
				cells: [{ type: "text", text: item.label } as SheetElement, ...rowTemplate],
			})),
		};
	}

	const content = node.content ?? [];
	const headerNode = content.find((c) => c.type === "grid_header");
	const rowNodes = content.filter((c): c is GridRowElement => c.type === "grid_row");
	return {
		header: headerNode ? { cells: headerNode.content } : undefined,
		rows: rowNodes.map((r) => ({
			key: r.key,
			storeKey: r.id || r.key,
			template: r.content,
			cells: r.content,
			rowClass: sanitizeClassAttr(r.class, `grid_row "${r.key}"`),
		})),
	};
}

function renderNode(node: SheetElement, path: string, bundles: StyleBundles) {
	const key = node.id ?? path;
	const dom = commonDomProps(node, path, bundles);

	// The repeater renders its template dynamically and owns its add/remove
	// controls, so it can't use the static `REGISTRY` path; it gets render
	// callbacks instead of `children`.
	if (node.type === "repeater") {
		return maybeWrapWhen(
			node,
			path,
			dom,
			key,
			<Repeater
				key={key}
				name={node.name}
				template={node.content}
				header={node.header}
				rowLayout={node.row_layout}
				gridTemplateColumns={validateColumns(node.columns, `repeater "${node.name}"`)}
				rowClass={sanitizeClassAttr(
					node.row_class,
					`repeater "${node.name}" row_class`,
				)}
				addLabel={node.add_label}
				addClass={sanitizeClassAttr(
					node.add_class,
					`repeater "${node.name}" add_class`,
				)}
				addButtonPos={node.add_button_pos}
				min={node.min}
				max={node.max}
				{...dom}
				renderCell={(cell, rowKey, cellIndex) =>
					renderNode(cell, `${path}/row/${rowKey}/${cellIndex}`, bundles)
				}
				renderHeaderCell={(cell, i) => renderNode(cell, `${path}/header/${i}`, bundles)}
			/>,
		);
	}

	// Layout containers validate their own keys here rather than in the
	// registry path, which forwards raw values.
	if (node.type === "row") {
		return maybeWrapWhen(
			node,
			path,
			dom,
			key,
			<Row
				key={key}
				{...dom}
				orient={resolveOrient(node.orient_children, "horizontal", `row at ${path}`)}
			>
				{(node.content ?? []).map((child, i) =>
					renderNode(child, `${path}/${i}`, bundles),
				)}
			</Row>,
		);
	}

	if (node.type === "section") {
		return maybeWrapWhen(
			node,
			path,
			dom,
			key,
			<Section
				key={key}
				{...dom}
				orient={resolveOrient(node.orient_children, "vertical", `section at ${path}`)}
			>
				{(node.content ?? []).map((child, i) =>
					renderNode(child, `${path}/${i}`, bundles),
				)}
			</Section>,
		);
	}

	if (node.type === "column") {
		const context = `column at ${path}`;
		return maybeWrapWhen(
			node,
			path,
			dom,
			key,
			<Column
				key={key}
				{...dom}
				orient={resolveOrient(node.orient_children, "vertical", context)}
				width={validateColumnWidth(node.width, context)}
				grow={validateColumnGrow(node.grow, context)}
			>
				{(node.content ?? []).map((child, i) =>
					renderNode(child, `${path}/${i}`, bundles),
				)}
			</Column>,
		);
	}

	// The renderer picks which control owns the group's label id.
	if (node.type === "group") {
		return maybeWrapWhen(
			node,
			path,
			dom,
			key,
			<Group
				key={key}
				{...dom}
				labelFor={groupLabelTarget(node.content)}
				labelText={
					node.content
						.filter((child) => child.type === "label")
						.map((child) => child.text)
						.filter(Boolean)
						.join(" ") || undefined
				}
				roll={node.roll}
				rollReason={groupRollReason(node.content)}
			>
				{node.content.map((child, i) => renderNode(child, `${path}/${i}`, bundles))}
			</Group>,
		);
	}

	// Like the repeater, grid needs render callbacks rather than pre-rendered
	// children.
	if (node.type === "grid") {
		const { header, rows } = normalizeGrid(node);
		return maybeWrapWhen(
			node,
			path,
			dom,
			key,
			<Grid
				key={key}
				name={node.name}
				gridTemplateColumns={validateColumns(node.columns, `grid "${node.name}"`)}
				rowClass={sanitizeClassAttr(node.row_class, `grid "${node.name}" row_class`)}
				{...dom}
				header={header}
				rows={rows}
				renderCell={(cell, rowKey, cellIndex) =>
					renderNode(cell, `${path}/row/${rowKey}/${cellIndex}`, bundles)
				}
				renderHeaderCell={(cell, i) => renderNode(cell, `${path}/header/${i}`, bundles)}
			/>,
		);
	}

	// `loop` needs render callbacks and per-iteration providers. Its `class` /
	// `styles` / `class_when` / `style_when` apply per iteration (a condition can
	// key off `$index`), so they go to `Loop`, not `maybeWrapWhen`.
	if (node.type === "loop") {
		return (
			<Loop
				key={key}
				items={node.items}
				count={node.count}
				template={node.content}
				itemClassName={dom.className}
				itemStyle={dom.style}
				classWhen={node.class_when}
				styleWhen={node.style_when}
				context={path}
				renderBody={(cell, index, cellIndex) =>
					renderNode(cell, `${path}/${index}/${cellIndex}`, bundles)
				}
			/>
		);
	}

	const Component = REGISTRY[node.type];
	if (!Component) {
		if (import.meta.env.DEV) {
			console.warn(`[sheet] unknown element type "${node.type}" at ${path}`);
		}
		return null;
	}

	const props: Record<string, unknown> = {};
	for (const [k, value] of Object.entries(node)) {
		if (!RESERVED_KEYS.has(k)) props[k] = value;
	}
	Object.assign(props, dom);

	const content = "content" in node ? node.content : undefined;
	const children = Array.isArray(content)
		? content.map((child, i) => renderNode(child, `${path}/${i}`, bundles))
		: undefined;

	return maybeWrapWhen(
		node,
		path,
		dom,
		key,
		<Component key={key} {...props}>
			{children}
		</Component>,
	);
}

/**
 * Must be rendered inside a `<SheetValuesProvider>`.
 */
export function SheetRenderer({
	schema,
	onRoll,
	rollBlockedReason,
}: {
	schema: SheetSchema;
	/**
	 * Receives a roll the user activated on a rollable element (display mode
	 * only). Without it, and without `rollBlockedReason`, rollable elements show
	 * no roll UI at all.
	 */
	onRoll?: OnRoll;
	/**
	 * Why the host can't take rolls right now (no `onRoll` then). Rollable elements
	 * still show their dice icon, unclickable, with this in the tooltip.
	 */
	rollBlockedReason?: string;
}) {
	const store = useSheetStore();
	const mode = useSheetMode();
	const completed = useRef(false);
	if (mode === "display" && !completed.current) {
		completed.current = true;
		store.set([], completeDisplayValues(schema.elements, store.snapshot()));
	}

	return (
		<div className={styles["container"]}>
			<div className={styles["root"]}>
				<RollContext.Provider value={onRoll}>
					<RollBlockedContext.Provider value={rollBlockedReason}>
						<RootScopeProvider nodes={schema.elements}>
							<CollapsibleScopeProvider>
								{schema.elements.map((node, i) =>
									renderNode(node, `${i}`, schema.classes),
								)}
							</CollapsibleScopeProvider>
						</RootScopeProvider>
					</RollBlockedContext.Provider>
				</RollContext.Provider>
			</div>
		</div>
	);
}
