import clsx from "clsx";
import {
	type ComponentType,
	type CSSProperties,
	cloneElement,
	type ReactElement,
	type ReactNode,
	useRef,
} from "react";
import "./char-sheet.css";
import { autoTable } from "./auto-columns";
import { BlockBoundary, BlockError, warnBlockFailed } from "./BlockBoundary";
import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { Collapsible } from "./Collapsible";
import { CollapsibleToggle } from "./CollapsibleToggle";
import styles from "./char-sheet.module.css";
import { CollapsibleScopeProvider } from "./collapsible-scope";
import { CONTROL_TYPES } from "./control-types";
import { DesignContext, type DesignNodeProps } from "./design-node";
import { completeDisplayValues } from "./display-values";
import { Grid, type GridHeader, type GridRow } from "./Grid";
import { Group } from "./Group";
import {
	childFlow,
	type Flow,
	hasLabel,
	hasSeveralControls,
	isNumberGroup,
	isShortGroup,
} from "./group-layout";
import { Header } from "./Header";
import { Input } from "./Input";
import { Label } from "./Label";
import { List } from "./List";
import { Loop } from "./Loop";
import { type NodePath, pathKey, ROOT_SLOT } from "./node-path";
import { Repeater } from "./Repeater";
import { groupRollReason } from "./roll";
import { type OnRoll, RollBlockedContext, RollContext } from "./roll-context";
import { Section } from "./Section";
import { Select } from "./Select";
import { isNode, nodeList } from "./scope-keys";
import { sectionKind } from "./section-kind";
import {
	GroupLabelSlot,
	RootScopeProvider,
	useSheetMode,
	useSheetStore,
} from "./sheet-values";
import {
	resolveElementStyles,
	resolveOrient,
	validateColumns,
	validateSectionGrow,
	validateSectionWidth,
} from "./style-allowlist";
import { Text } from "./Text";
import { Textarea } from "./Textarea";
import type {
	BaseElement,
	GridElement,
	HeaderElement,
	RepeaterElement,
	SheetElement,
	SheetSchema,
	StyleBundle,
	TemplateGridElement,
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
 * the schema's `classes` map; `path` is for DEV warnings; `designPath` is set
 * only in design mode.
 */
function commonDomProps(
	node: BaseElement,
	path: string,
	bundles: StyleBundles,
	designPath?: NodePath,
): { className?: string; style?: CSSProperties } & DesignNodeProps {
	const { className, style } = resolveElementStyles(
		node.class,
		node.styles,
		bundles,
		path,
	);
	const props: { className?: string; style?: CSSProperties } & DesignNodeProps = {};
	if (className != null) props.className = className;
	if (style != null) props.style = style;
	if (designPath != null) props["data-sheet-node"] = pathKey(designPath);
	return props;
}

/**
 * `base` is the static `className` / `style` from `commonDomProps`; the
 * conditional set layers on top.
 */
function maybeWrapWhen(
	node: BaseElement,
	context: string,
	base: { className?: string; style?: CSSProperties },
	element: ReactElement,
): ReactElement {
	if (node.class_when == null && node.style_when == null) return element;
	return (
		<WhenStyled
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
 * The `name` of the control a `group`'s `label`(s) should wire to: the one
 * flagged `attach_label`, else the sole bound control, else undefined (labels
 * render unassociated).
 *
 * Only `CONTROL_TYPES` count as bound controls: they render a real labelable
 * element for a `<label htmlFor>` to point at. A computed `text` is deliberately
 * not one: it's a read-only `<span>`, so a label sitting beside it is a plain
 * literal `text` block, not a semantic `<label>`.
 */
function groupLabelTarget(content: SheetElement[]): string | undefined {
	const named = content.filter(
		(c): c is SheetElement & { name: string } =>
			isNode(c) && typeof (c as { name?: unknown }).name === "string",
	);
	const explicit = named.find(
		(c) => (c as { attach_label?: unknown }).attach_label === true,
	);
	if (explicit) return explicit.name;
	const bound = named.filter((c) => CONTROL_TYPES.has(c.type));
	return bound.length === 1 ? bound[0].name : undefined;
}

function rowDomProps(node: BaseElement, context: string, bundles: StyleBundles) {
	const { className, style } = resolveElementStyles(
		node.class,
		node.styles,
		bundles,
		context,
	);
	return { rowClass: className, style };
}

/**
 * `grid_row` and `grid_header` aren't blocks of their own, so what they throw on
 * is caught here: null means their `class` / `styles` can't be read.
 */
function tryRowDomProps(node: BaseElement, context: string, bundles: StyleBundles) {
	try {
		return rowDomProps(node, context, bundles);
	} catch (err) {
		warnBlockFailed(context, err);
		return null;
	}
}

interface NormalizedGrid {
	header?: GridHeader;
	rows: GridRow[];
	headerPaths: NodePath[];
	/** JSON path of each cell of each row, by row key then cell index. */
	rowPaths: Map<string, NodePath[]>;
}

/**
 * Flattens a `template_grid` or `grid` into one header + row list for `Grid`.
 * A template grid (`items` + `template`) synthesises a leading literal `text`
 * label cell per row; a grid (`content`) reads `grid_header` / `grid_row`
 * straight through. The paths map each cell back to the node that authored it:
 * a template grid's label cell has none of its own, so it maps to the grid.
 */
function normalizeGrid(
	node: GridElement | TemplateGridElement,
	jsonPath: NodePath,
	design: boolean,
	bundles: StyleBundles,
	emptyFor: (path: NodePath, label: string) => ReactNode,
): NormalizedGrid {
	const nodeKey = (path: NodePath) => (design ? pathKey(path) : undefined);

	if (node.type === "template_grid") {
		const rowTemplate = node.template ?? [];
		const templatePaths = rowTemplate.map(
			(_, i): NodePath => [...jsonPath, "template", i],
		);
		const rowPaths = new Map<string, NodePath[]>();
		const items = node.items ?? [];
		for (const item of items.filter(isNode)) {
			rowPaths.set(item.key, [jsonPath, ...templatePaths]);
		}
		const hasHeader = node.header != null && node.header.length > 0;
		return {
			header: hasHeader ? { cells: node.header ?? [] } : undefined,
			headerPaths: (node.header ?? []).map(
				(_, i): NodePath => [...jsonPath, "header", i],
			),
			rowPaths,
			rows: items.flatMap((item, index) =>
				isNode(item)
					? {
							key: item.key,
							"data-grid-item": design ? index : undefined,
							storeKey: item.id || item.key,
							template: rowTemplate,
							cells: [
								{
									type: "text",
									text: item.label,
									...(node.label_roll ? { roll: node.label_roll } : {}),
								} as SheetElement,
								...rowTemplate,
							],
						}
					: [],
			),
		};
	}

	const content = node.content ?? [];
	const headerIndex = content.findIndex((c) => isNode(c) && c.type === "grid_header");
	const headerNode = headerIndex >= 0 ? content[headerIndex] : undefined;
	const headerBase: NodePath = [...jsonPath, "content", headerIndex];
	const rowPaths = new Map<string, NodePath[]>();
	const rows: GridRow[] = [];
	content.forEach((c, index) => {
		if (!isNode(c) || c.type !== "grid_row") return;
		const base: NodePath = [...jsonPath, "content", index];
		const rowContent = nodeList(c.content);
		rowPaths.set(
			c.key,
			rowContent.map((_, i): NodePath => [...base, "content", i]),
		);
		const dom = tryRowDomProps(c, `grid_row "${c.key}"`, bundles);
		const cells = dom ? rowContent : nodeList(undefined);
		let empty: ReactNode;
		if (!dom) empty = <BlockError />;
		else if (design && cells.length === 0) empty = emptyFor(base, "row");
		rows.push({
			key: c.key,
			storeKey: c.id || c.key,
			template: rowContent,
			cells,
			...dom,
			"data-sheet-node": nodeKey(base),
			empty,
		});
	});

	let header: GridHeader | undefined;
	let headerPaths: NodePath[] = [];
	if (headerNode?.type === "grid_header") {
		const headerContent = nodeList(headerNode.content);
		const dom = tryRowDomProps(headerNode, "grid_header", bundles);
		let empty: ReactNode;
		if (!dom) empty = <BlockError />;
		else if (design && headerContent.length === 0) {
			empty = emptyFor(headerBase, "header");
		}
		header = {
			cells: dom ? headerContent : nodeList(undefined),
			className: dom?.rowClass,
			style: dom?.style,
			"data-sheet-node": nodeKey(headerBase),
			empty,
		};
		headerPaths = headerContent.map((_, i): NodePath => [...headerBase, "content", i]);
	}
	return { header, headerPaths, rowPaths, rows };
}

/** An empty container's placeholder, as the builder sees it. */
export interface EmptySlot {
	/** The container's own path; the empty list is its `content`. */
	path: NodePath;
	/** `section`, `row`, `column`, `group`, `collapsible`, and so on. */
	label: string;
	/** `field`: a group's prompt for its missing control; default `empty`. */
	kind?: "empty" | "field";
}

interface RenderCtx {
	bundles: StyleBundles;
	design: boolean;
	renderEmptySlot?: (slot: EmptySlot) => ReactNode;
}

function designEmpty(ctx: RenderCtx, jsonPath: NodePath, label: string): ReactNode {
	return (
		<div className={styles["design-empty"]}>
			{ctx.renderEmptySlot?.({ path: jsonPath, label }) ?? `Empty ${label}`}
		</div>
	);
}

/** Where a node sits, and what that asks of it. */
interface Place {
	flow: Flow;
	/** For a cell of a table; see `tableCellClass`. */
	cellClass?: string;
	/** Below a header bar in a vertical section. */
	margined?: boolean;
}

const isHeaderBar = (node: SheetElement) =>
	isNode(node) && node.type === "header" && node.headerbar !== false;

function renderChildren(
	list: SheetElement[] | undefined,
	path: string,
	jsonPath: NodePath,
	ctx: RenderCtx,
	emptyLabel: string,
	flow: Flow,
	options: {
		/** The child a `group`'s controls may be `aria-labelledby`. */
		labelIndex?: number;
		/** Add margins to what follows a header bar, as a vertical section does. */
		marginBelowHeaders?: boolean;
	} = {},
): ReactNode {
	const { labelIndex, marginBelowHeaders } = options;
	if (ctx.design && (list == null || list.length === 0)) {
		return designEmpty(ctx, jsonPath, emptyLabel);
	}
	let margined = false;
	return (list ?? []).map((child, i) => {
		const bar = marginBelowHeaders && isHeaderBar(child);
		if (bar) margined = (child as HeaderElement).margin_content !== false;
		const element = renderNode(
			child,
			`${path}/${i}`,
			[...jsonPath, "content", i],
			ctx,
			{
				flow,
				margined: margined && !bar,
			},
		);
		return i === labelIndex ? (
			<GroupLabelSlot key={element.key}>{element}</GroupLabelSlot>
		) : (
			element
		);
	});
}

/**
 * A node's work happens in `Block`, under its own error boundary, so what it
 * throws on takes out only itself.
 */
function renderNode(
	node: SheetElement,
	path: string,
	jsonPath: NodePath,
	ctx: RenderCtx,
	place: Place,
) {
	return (
		<BlockBoundary
			key={node?.id || path}
			node={node}
			bundles={ctx.bundles}
			context={path}
			data-sheet-node={ctx.design ? pathKey(jsonPath) : undefined}
		>
			<Block node={node} path={path} jsonPath={jsonPath} ctx={ctx} place={place} />
		</BlockBoundary>
	);
}

/** A table's authored tracks, else the derived ones. */
function tableTracks(node: GridElement | TemplateGridElement | RepeaterElement) {
	const authored = validateColumns(node.columns, `${node.type} "${node.name}"`);
	if (authored != null) return { gridTemplateColumns: authored };
	if (node.type === "repeater" && node.row_layout !== "table") return {};
	const auto = autoTable(node);
	return {
		auto,
		gridTemplateColumns: auto.columns.map((c) => c.track).join(" ") || undefined,
	};
}

function Block({
	node,
	path,
	jsonPath,
	ctx,
	place,
}: {
	node: SheetElement;
	path: string;
	jsonPath: NodePath;
	ctx: RenderCtx;
	place: Place;
}) {
	const { bundles } = ctx;
	const dom = commonDomProps(node, path, bundles, ctx.design ? jsonPath : undefined);
	if (place.cellClass) dom.className = clsx(place.cellClass, dom.className);
	// An absolutely placed element sits where its author put it.
	if (place.margined && dom.style?.position !== "absolute") {
		dom.className = clsx(styles["below-header"], dom.className);
	}

	// The repeater renders its template dynamically and owns its add/remove
	// controls, so it can't use the static `REGISTRY` path; it gets render
	// callbacks instead of `children`.
	if (node.type === "repeater") {
		const tracks = tableTracks(node);
		const cellFlow = childFlow(node, place.flow);
		const row = resolveElementStyles(
			node.row_class,
			undefined,
			bundles,
			`repeater "${node.name}" row_class`,
		);
		const add = resolveElementStyles(
			node.add_class,
			undefined,
			bundles,
			`repeater "${node.name}" add_class`,
		);
		return maybeWrapWhen(
			node,
			path,
			dom,
			<Repeater
				name={node.name}
				template={nodeList(node.content)}
				header={node.header}
				rowLayout={node.row_layout}
				{...tracks}
				rowClass={row.className}
				rowStyle={row.style}
				addLabel={node.add_label}
				addClass={add.className}
				addStyle={add.style}
				addButtonPos={node.add_button_pos}
				min={node.min}
				max={node.max}
				{...dom}
				renderCell={(cell, rowKey, cellIndex, cellClass) =>
					renderNode(
						cell,
						`${path}/row/${rowKey}/${cellIndex}`,
						[...jsonPath, "content", cellIndex],
						ctx,
						{ flow: cellFlow, cellClass },
					)
				}
				renderHeaderCell={(cell, i) =>
					renderNode(cell, `${path}/header/${i}`, [...jsonPath, "header", i], ctx, {
						flow: "cell",
					})
				}
			/>,
		);
	}

	// Layout containers validate their own keys here rather than in the
	// registry path, which forwards raw values.
	if (node.type === "section") {
		const context = `section at ${path}`;
		const orient = resolveOrient(node.orient_children, "vertical", context);
		return maybeWrapWhen(
			node,
			path,
			dom,
			<Section
				{...dom}
				orient={orient}
				width={validateSectionWidth(node.width, context)}
				grow={validateSectionGrow(node.grow, context)}
			>
				{renderChildren(
					node.content,
					path,
					jsonPath,
					ctx,
					sectionKind(node),
					childFlow(node, place.flow),
					{ marginBelowHeaders: orient === "vertical" },
				)}
			</Section>,
		);
	}

	// The renderer picks which control owns the group's label id.
	if (node.type === "group") {
		const labelIndex = nodeList(node.content).findIndex((c) => c?.type === "label");
		const labelled = hasLabel(node);
		const inRow = place.flow === "row" && labelled;
		dom.className = clsx(
			inRow && styles["group--in-row"],
			inRow && hasSeveralControls(node) && styles["group--in-row-multi"],
			place.flow === "column" && isShortGroup(node) && styles["group--short"],
			place.flow === "column" &&
				labelled &&
				isNumberGroup(node) &&
				styles["group--number"],
			dom.className,
		);
		if (!dom.className) delete dom.className;
		return maybeWrapWhen(
			node,
			path,
			dom,
			<Group
				{...dom}
				labelFor={groupLabelTarget(node.content ?? [])}
				hasLabel={labelIndex >= 0}
				roll={node.roll}
				rollReason={groupRollReason(node.content ?? [])}
			>
				{renderChildren(
					node.content,
					path,
					jsonPath,
					ctx,
					"group",
					childFlow(node, place.flow),
					{ labelIndex },
				)}
				{ctx.design &&
				node.content?.length &&
				!node.content.some((c) => CONTROL_TYPES.has(c?.type))
					? ctx.renderEmptySlot?.({ path: jsonPath, label: "field", kind: "field" })
					: null}
			</Group>,
		);
	}

	// Like the repeater, grid needs render callbacks rather than pre-rendered
	// children.
	if (node.type === "grid" || node.type === "template_grid") {
		const { header, rows, headerPaths, rowPaths } = normalizeGrid(
			node,
			jsonPath,
			ctx.design,
			bundles,
			(emptyPath, label) => designEmpty(ctx, emptyPath, label),
		);
		const row = resolveElementStyles(
			node.row_class,
			undefined,
			bundles,
			`grid "${node.name}" row_class`,
		);
		return maybeWrapWhen(
			node,
			path,
			dom,
			<Grid
				name={node.name}
				{...tableTracks(node)}
				rowClass={row.className}
				rowStyle={row.style}
				{...dom}
				header={header}
				rows={rows}
				renderCell={(cell, rowKey, cellIndex, cellClass) =>
					renderNode(
						cell,
						`${path}/row/${rowKey}/${cellIndex}`,
						rowPaths.get(rowKey)?.[cellIndex] ?? jsonPath,
						ctx,
						{ flow: "cell", cellClass },
					)
				}
				renderHeaderCell={(cell, i) =>
					renderNode(cell, `${path}/header/${i}`, headerPaths[i] ?? jsonPath, ctx, {
						flow: "cell",
					})
				}
			/>,
		);
	}

	// `loop` needs render callbacks and per-iteration providers. Its `class` /
	// `styles` / `class_when` / `style_when` apply per iteration (a condition can
	// key off `$index`), so they go to `Loop`, not `maybeWrapWhen`.
	if (node.type === "loop") {
		return (
			<Loop
				items={node.items}
				count={node.count}
				template={nodeList(node.content)}
				itemClassName={dom.className}
				itemStyle={dom.style}
				classWhen={node.class_when}
				styleWhen={node.style_when}
				context={path}
				design={ctx.design}
				data-sheet-node={dom["data-sheet-node"]}
				renderBody={(cell, index, cellIndex) =>
					renderNode(
						cell,
						`${path}/${index}/${cellIndex}`,
						[...jsonPath, "content", cellIndex],
						ctx,
						{ flow: childFlow(node, place.flow) },
					)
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
	if (ctx.design && node.type === "collapsible") props["collapsed"] = false;

	const content = "content" in node ? node.content : undefined;
	if (node.type === "collapsible") props["nodes"] = content;
	const children =
		node.type === "collapsible"
			? renderChildren(
					content,
					path,
					jsonPath,
					ctx,
					"collapsible",
					childFlow(node, place.flow),
				)
			: Array.isArray(content)
				? content.map((child, i) =>
						renderNode(child, `${path}/${i}`, [...jsonPath, "content", i], ctx, {
							flow: childFlow(node, place.flow),
						}),
					)
				: undefined;

	return maybeWrapWhen(node, path, dom, <Component {...props}>{children}</Component>);
}

/**
 * Must be rendered inside a `<SheetValuesProvider>`.
 */
export function SheetRenderer({
	schema,
	onRoll,
	rollBlockedReason,
	design = false,
	renderEmptySlot,
}: {
	schema: SheetSchema;
	/**
	 * Builder canvas: every node's DOM root carries `data-sheet-node` (its JSON
	 * path), empty containers show a placeholder, and collapsibles and empty loops
	 * render open. Leaves the output untouched when false.
	 */
	design?: boolean;
	/** Design mode only: replaces the text inside an empty container's placeholder. */
	renderEmptySlot?: (slot: EmptySlot) => ReactNode;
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

	const ctx: RenderCtx = {
		bundles: schema.classes,
		design,
		renderEmptySlot: design ? renderEmptySlot : undefined,
	};

	return (
		<div className={styles["container"]}>
			<div className={clsx(styles["root"], mode === "edit" && styles["root--edit"])}>
				<DesignContext.Provider value={design}>
					<RollContext.Provider value={onRoll}>
						<RollBlockedContext.Provider value={rollBlockedReason}>
							<RootScopeProvider nodes={schema.elements}>
								<CollapsibleScopeProvider>
									{schema.elements.map((node, i) =>
										renderNode(node, `${i}`, [ROOT_SLOT, i], ctx, {
											flow: "column",
										}),
									)}
								</CollapsibleScopeProvider>
							</RootScopeProvider>
						</RollBlockedContext.Provider>
					</RollContext.Provider>
				</DesignContext.Provider>
			</div>
		</div>
	);
}
