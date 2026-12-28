import clsx from "clsx";
import {
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { Button } from "react-aria-components";
import { DesignCanvas, nodeSelector, parsePathKey } from "../-components/design-canvas";
import { SheetRenderer } from "../-components/SheetRenderer";
import { SheetValuesProvider } from "../-components/sheet-values";
import type { SheetSchema } from "../-components/types";
import { AddElementPopover } from "./AddElementPopover";
import { BuilderToolbar } from "./BuilderToolbar";
import styles from "./builder.module.css";
import {
	DESCRIPTORS,
	type PaletteEntry,
	requiredBlock,
	slotAxis,
	slotsOf,
} from "./descriptors";
import { EditPane, type PaneTab } from "./EditPane";
import { hasInspectorLists } from "./Inspector";
import { LayersTree } from "./LayersTree";
import {
	type DropPosition,
	dropDestination,
	type LayerRow,
	type ListChange,
	layerTree,
	pruneKeys,
	shiftKeys,
	withAncestors,
} from "./layers";
import {
	getNode,
	isValidPath,
	type Layout,
	type NodePath,
	parentOf,
	pathKey,
	ROOT_SLOT,
} from "./paths";
import {
	collectRequired,
	REQUIRED_FIELDS,
	REQUIRED_NAMES,
	type RequiredName,
	requiredFieldFor,
	requiredLabel,
	requiredLoss,
} from "./required";
import { SelectionHandles } from "./SelectionHandles";
import {
	type InsertMode,
	type InsertTarget,
	insertTarget,
	insertWording,
	moveNotice,
	newNode,
	nodeLabel,
	slotTarget,
} from "./targets";
import {
	canMoveTo,
	duplicate,
	insert,
	move,
	moveTo,
	type OpResult,
	remove,
	setKey,
	TreeOpError,
} from "./tree-ops";
import {
	type BuilderHistory,
	serializeLayout,
	useBuilderHistory,
} from "./use-builder-history";
import { useBuilderShortcuts } from "./use-builder-shortcuts";

const SLOT_ATTR = "data-add-slot";
const TOOLBAR_ADD = "toolbar";

// The tab a closed pane reopens on when a block is selected.
const DEFAULT_TAB: PaneTab = "settings";

// A click on bare page background closes the pane. Anything here is part of the
// builder or a control that does its own thing, and popovers portal out of it.
const KEEP_SELECTION_SELECTOR = [
	"[data-builder-pane]",
	"[data-sheet-node]",
	`[${SLOT_ATTR}]`,
	"button, a, input, select, textarea, label",
	"[role='dialog'], [role='menu'], [role='listbox'], [role='toolbar'], [role='alert']",
].join(", ");

const inLayersTree = (el: Element | null) => el?.closest("[data-layers-tree]") != null;

const slotKeyAt = (target: EventTarget | null): string | null =>
	target instanceof Element
		? (target.closest(`[${SLOT_ATTR}]`)?.getAttribute(SLOT_ATTR) ?? null)
		: null;

export function TemplateBuilder({
	schema,
	onChange,
	onOpenCode,
	history: sharedHistory,
}: {
	/** Any parsed layout, including `{}` and one with no `elements` yet. */
	schema: Layout;
	onChange: (next: SheetSchema) => void;
	onOpenCode?: () => void;
	/** Lets the caller keep the undo stack alive while this builder is unmounted. */
	history?: BuilderHistory;
}) {
	const [selection, setSelection] = useState<NodePath | null>(null);
	const [focusItem, setFocusItem] = useState<{ index: number } | null>(null);
	// Which add popover is open: at most one, named by where it was opened.
	const [openAdd, setOpenAdd] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	// The hook can't be skipped when a history is passed in, so it is created
	// regardless and left unused.
	const ownHistory = useBuilderHistory(schema as SheetSchema, onChange);
	const history = sharedHistory ?? ownHistory;
	// Tied to the layout it produced, so any later edit (even an undo) drops it.
	const [notice, setNotice] = useState<{ message: string; layout: string } | null>(
		null,
	);
	const [tab, setTab] = useState<PaneTab>(DEFAULT_TAB);
	// The compiler skips this component, and React Aria rebuilds the whole tree
	// whenever the row objects change.
	const layers = useMemo(() => layerTree(schema), [schema]);
	const [expanded, setExpanded] = useState<ReadonlySet<string>>(
		() => new Set(layers.map((row) => row.key)),
	);
	const [treeFocus, setTreeFocus] = useState<object | null>(null);
	const wrapRef = useRef<HTMLDivElement>(null);
	const slotAnchor = useRef<HTMLElement | null>(null);
	const slotWasOpen = useRef(false);

	// An external edit (the Code tab) can leave the path pointing at nothing.
	let selected = selection;
	if (selection && !isValidPath(schema, selection)) {
		selected = null;
		setSelection(null);
		setOpenAdd(null);
	}

	// Layers is the only tab that needs no selection, so it alone keeps the pane open.
	const paneOpen = selected !== null || tab === "layers";
	if (!paneOpen && tab !== DEFAULT_TAB) setTab(DEFAULT_TAB);
	const selectedNode = selected ? getNode(schema, selected) : undefined;
	if (tab === "lists" && selectedNode && !hasInspectorLists(selectedNode)) {
		setTab("settings");
	}

	let activeNotice = notice;
	if (notice && notice.layout !== serializeLayout(schema as SheetSchema)) {
		activeNotice = null;
		setNotice(null);
	}

	// Row keys are positions, so undo and Code tab edits can leave some naming nothing.
	const pruned = pruneKeys(expanded, layers);
	if (pruned !== expanded) setExpanded(pruned);

	const select = (path: NodePath | null, item?: number) => {
		// The canvas swallows mousedown, so focus stays in an inspector field that
		// would otherwise be unmounted without ever committing its edit. The tree
		// selects as focus moves through it, so it has to keep focus.
		const active = document.activeElement;
		if (active instanceof HTMLElement && !inLayersTree(active)) active.blur();
		if (path) setExpanded((keys) => withAncestors(keys, path));
		setSelection(path);
		// A fresh object each time, so clicking the same label again refocuses it.
		setFocusItem(item === undefined ? null : { index: item });
		if (item !== undefined) setTab("lists");
		setOpenAdd(null);
		setError(null);
		setNotice(null);
	};

	// Arrowing through the Layers tree selects blocks, so that tab has to stay put.
	const startOnSettings = () =>
		setTab((current) => (current === "layers" ? current : "settings"));

	const closePane = () => {
		select(null);
		setTab(DEFAULT_TAB);
		setTreeFocus(null);
	};

	const showTab = (next: PaneTab) => {
		// A tab is selected before it takes focus, so the field being typed in would
		// be unmounted without committing. Only fields: arrow keys keep tab focus.
		const active = document.activeElement;
		if (
			active instanceof HTMLElement &&
			active.matches("input, textarea, [contenteditable]")
		) {
			active.blur();
		}
		// Returning to Lists would otherwise refocus the item clicked earlier.
		setFocusItem(null);
		setTab(next);
	};

	const selectOnCanvas = (path: NodePath, item?: number) => {
		// An item label click sends focus to its field instead.
		if (item === undefined && inLayersTree(document.activeElement)) setTreeFocus({});
		select(path, item);
		if (item === undefined && (!selected || pathKey(path) !== pathKey(selected))) {
			startOnSettings();
		}
	};

	// The focused row's key will name a different block once the layout changes.
	const followTreeFocus = () => {
		if (inLayersTree(document.activeElement)) setTreeFocus({});
	};

	const undo = () => {
		followTreeFocus();
		history.undo();
	};
	const redo = () => {
		followTreeFocus();
		history.redo();
	};

	const showLayers = () => {
		showTab("layers");
		setTreeFocus({});
		if (selected) setExpanded((keys) => withAncestors(keys, selected));
	};

	const apply = <R extends OpResult>(
		run: () => R,
		changeOf?: (result: R) => ListChange | null,
	): R | null => {
		try {
			const result = run();
			const lost = requiredLoss(schema, result.schema);
			if (lost) throw new TreeOpError(lost);
			followTreeFocus();
			history.commit(result.schema);
			const change = changeOf?.(result);
			setExpanded((keys) => {
				const shifted = change ? shiftKeys(keys, change) : keys;
				return result.selection ? withAncestors(shifted, result.selection) : shifted;
			});
			setSelection(result.selection);
			setFocusItem(null);
			setOpenAdd(null);
			setError(null);
			setNotice(null);
			return result;
		} catch (err) {
			if (!(err instanceof TreeOpError)) throw err;
			setError(err.message);
			return null;
		}
	};

	const inserted = (result: OpResult): ListChange | null =>
		result.selection && { type: "insert", path: result.selection };

	const insertAt = (target: InsertTarget, entry: PaletteEntry) => {
		const result = apply(
			() =>
				insert(
					schema,
					target.parentPath,
					target.slot,
					target.index,
					newNode(schema, target, entry),
				),
			inserted,
		);
		if (result) startOnSettings();
		return result;
	};

	const selectedKey = selected ? pathKey(selected) : null;
	// Selection changes only: scrolling on every edit would fight the user's own scrolling.
	useEffect(() => {
		if (selectedKey === null) return;
		const node = wrapRef.current?.querySelector(nodeSelector(selectedKey));
		// jsdom has no scrollIntoView.
		if (node && typeof node.scrollIntoView === "function") {
			node.scrollIntoView({ block: "nearest" });
		}
	}, [selectedKey]);

	useEffect(() => {
		if (!paneOpen) return;
		// Not `click`: opening a react-aria popover makes the page inert on
		// pointerdown, so the click that follows is retargeted to <body>.
		const onPagePress = (e: globalThis.PointerEvent) => {
			if (!(e.target instanceof Element)) return;
			if (e.target.closest(KEEP_SELECTION_SELECTOR)) return;
			setSelection(null);
			setTab(DEFAULT_TAB);
			setOpenAdd(null);
			setNotice(null);
		};
		document.addEventListener("pointerdown", onPagePress);
		return () => document.removeEventListener("pointerdown", onPagePress);
	}, [paneOpen]);

	const parent = selected ? parentOf(selected) : null;
	const moveSelected = (delta: -1 | 1) =>
		selected &&
		apply(
			() => move(schema, selected, delta),
			(result) =>
				result.selection && {
					type: "move",
					path: selected,
					to: result.selection,
				},
		);
	const showNotice = (message: string, next: SheetSchema) =>
		setNotice({ message, layout: serializeLayout(next) });
	const canDrop = (from: NodePath, row: LayerRow, position: DropPosition) => {
		const to = dropDestination(schema, row, position);
		return (
			to !== null &&
			canMoveTo(schema, from, to.parentPath, to.slot, to.index, to.between)
		);
	};
	const dropBlock = (from: NodePath, row: LayerRow, position: DropPosition) => {
		const to = dropDestination(schema, row, position);
		const node = getNode(schema, from);
		if (!to || !node) return;
		const result = apply(
			() => moveTo(schema, from, to.parentPath, to.slot, to.index),
			({ selection }) => ({ type: "move", path: from, to: selection }),
		);
		if (!result) return;
		setTreeFocus({});
		const message = moveNotice(node, result);
		if (message) showNotice(message, result.schema);
	};
	const duplicateSelected = () =>
		selected && apply(() => duplicate(schema, selected), inserted);
	const deleteSelected = () => {
		if (!selected) return;
		const node = getNode(schema, selected);
		const result = apply(
			() => remove(schema, selected),
			() => ({ type: "remove", path: selected }),
		);
		if (result && node) showNotice(`Deleted ${nodeLabel(node)}.`, result.schema);
	};
	const selectParent = () => parent?.parentPath && select(parent.parentPath);

	useBuilderShortcuts(
		{
			onUndo: undo,
			onRedo: redo,
			onMove: moveSelected,
			onDuplicate: duplicateSelected,
			onDelete: deleteSelected,
			onClose: closePane,
		},
		{
			hasSelection: selected !== null,
			paneOpen,
			canUndo: history.canUndo,
			canRedo: history.canRedo,
		},
	);

	const addControl = (
		id: string,
		target: InsertTarget,
		label: ReactNode,
		className: string | undefined,
		ariaLabel?: string,
	) => (
		<AddElementPopover
			key={id}
			schema={schema}
			target={target}
			isOpen={openAdd === id}
			onOpenChange={(open) => setOpenAdd(open ? id : null)}
			onInsert={(entry) => insertAt(target, entry)}
			trigger={(props) => (
				<Button {...props} className={className} aria-label={ariaLabel}>
					{label}
				</Button>
			)}
		/>
	);

	const openSlot = openAdd?.startsWith("slot:") ? openAdd.slice("slot:".length) : null;
	const slotPath = openSlot ? parsePathKey(openSlot) : null;
	const slotContainer = slotPath ? getNode(schema, slotPath) : undefined;

	// The empty-slot button lives inside DesignCanvas, whose capture handlers
	// swallow every press on a node, so the canvas section handles it first.
	const onSlotPointerDown = (e: PointerEvent | MouseEvent) => {
		const key = slotKeyAt(e.target);
		if (key == null) return;
		e.stopPropagation();
		if (e.type === "pointerdown") slotWasOpen.current = openAdd === `slot:${key}`;
	};
	const onSlotClick = (e: MouseEvent) => {
		const key = slotKeyAt(e.target);
		if (key == null) return;
		e.stopPropagation();
		const id = `slot:${key}`;
		if (slotWasOpen.current) {
			slotWasOpen.current = false;
			setOpenAdd(null);
			return;
		}
		slotAnchor.current = (e.target as Element).closest<HTMLElement>(`[${SLOT_ATTR}]`);
		setOpenAdd(id);
	};

	const hasElements = Array.isArray(schema.elements) && schema.elements.length > 0;
	const hasSlot = selectedNode ? slotsOf(selectedNode).length > 0 : false;

	const handleAxis = parent
		? slotAxis(schema, parent.parentPath, parent.slot)
		: "vertical";
	const sideBySide = handleAxis === "horizontal";
	const startModes: InsertMode[] = sideBySide ? ["before"] : ["before", "after"];
	if (hasSlot) startModes.push("inside");
	const endModes: InsertMode[] = sideBySide ? ["after"] : [];
	const handle = (mode: InsertMode) => {
		const { glyph, label } = insertWording(handleAxis, mode);
		return addControl(
			`handle-${mode}`,
			insertTarget(schema, selected, mode),
			glyph,
			styles["handle"],
			label,
		);
	};

	const rootLength = Array.isArray(schema.elements) ? schema.elements.length : 0;
	const appendRequired = (keys: readonly RequiredName[]) =>
		apply(() => {
			let next: OpResult | null = null;
			keys.forEach((key, i) => {
				const result = insert(
					next?.schema ?? schema,
					null,
					ROOT_SLOT,
					rootLength + i,
					requiredBlock(key),
				);
				next = next ? { ...result, selection: next.selection } : result;
			});
			if (!next) throw new TreeOpError("Nothing to add");
			return next;
		});

	const requiredInfo = selected ? requiredFieldFor(schema, selected) : null;
	let deleteBlock: string | null = null;
	if (selected) {
		try {
			deleteBlock = requiredLoss(schema, remove(schema, selected).schema);
		} catch (err) {
			if (!(err instanceof TreeOpError)) throw err;
		}
	}

	const found = collectRequired(schema);
	const missing = REQUIRED_NAMES.filter((key) => found[key].matches.length === 0);
	const conflicts = REQUIRED_NAMES.flatMap((key) =>
		found[key].conflicts.map((path) => ({ key, node: getNode(schema, path) })),
	);
	const missingText = missing
		.map((key) => `a ${requiredLabel(key)} field`)
		.join(" and ");
	let requiredNotice: string | null = null;
	if (conflicts.length > 0) {
		const clashes = conflicts
			.map(
				({ key, node }) =>
					`${node ? nodeLabel(node) : `An element named "${key}"`} uses the name the ${requiredLabel(key)} field needs, and that field has to be of type ${DESCRIPTORS[REQUIRED_FIELDS[key]].label}`,
			)
			.join(". ");
		requiredNotice = `This template can't be published: ${clashes}. Rename or delete it first.`;
	} else if (missing.length > 0) {
		requiredNotice = `This template can't be published until it has ${missingText}.`;
	}

	return (
		<div className={clsx(styles["builder"], paneOpen && styles["docked"])}>
			<BuilderToolbar
				canUndo={history.canUndo}
				canRedo={history.canRedo}
				onUndo={history.undo}
				onRedo={history.redo}
				onShowLayers={showLayers}
				addElement={addControl(
					TOOLBAR_ADD,
					insertTarget(schema, selected, null),
					"+ Add element",
					styles["add-button"],
				)}
			/>
			{activeNotice ? (
				<div role="status" className={styles["notice"]}>
					<span className={styles["notice-text"]}>{activeNotice.message}</span>
					<button type="button" onClick={history.undo}>
						Undo
					</button>
					<button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>
						×
					</button>
				</div>
			) : null}
			{error ? (
				<div className="error" role="alert">
					{error}
				</div>
			) : null}
			{requiredNotice ? (
				<div role="note" className={styles["notice"]}>
					<span className={styles["notice-text"]}>{requiredNotice}</span>
					{conflicts.length === 0 ? (
						<button type="button" onClick={() => appendRequired(missing)}>
							Add them
						</button>
					) : null}
				</div>
			) : null}
			<div ref={wrapRef} className={styles["canvas-wrap"]}>
				{/* A press on bare canvas never reaches DesignCanvas's capture handler. */}
				{/* biome-ignore lint/a11y/useKeyWithClickEvents: Esc deselects (see use-builder-shortcuts) */}
				<section
					className={styles["canvas"]}
					aria-label="Template canvas"
					onPointerDownCapture={onSlotPointerDown}
					onMouseDownCapture={onSlotPointerDown}
					onClickCapture={onSlotClick}
					onClick={closePane}
				>
					{hasElements ? (
						<SheetValuesProvider mode="edit">
							<DesignCanvas selected={selected} onSelect={selectOnCanvas}>
								<SheetRenderer
									schema={schema as SheetSchema}
									design
									renderEmptySlot={({ path, label, kind }) => (
										<button
											type="button"
											className={clsx(
												styles["empty-add"],
												kind === "field" && styles["field-add"],
											)}
											{...{ [SLOT_ATTR]: pathKey(path) }}
										>
											{kind === "field" ? "+ Add field" : `+ Add to empty ${label}`}
										</button>
									)}
								/>
							</DesignCanvas>
						</SheetValuesProvider>
					) : (
						<div className={styles["canvas-empty"]}>
							<p>
								This template is empty. Use Add element, or add the required fields
								above.
							</p>
						</div>
					)}
				</section>
				{selected ? (
					<SelectionHandles
						wrapRef={wrapRef}
						nodeKey={pathKey(selected)}
						start={startModes.map(handle)}
						end={endModes.map(handle)}
					/>
				) : null}
			</div>
			{slotPath && slotContainer ? (
				<AddElementPopover
					schema={schema}
					target={slotTarget(schema, slotPath, "content")}
					isOpen
					onOpenChange={(open) => !open && setOpenAdd(null)}
					onInsert={(entry) => insertAt(slotTarget(schema, slotPath, "content"), entry)}
					anchorRef={slotAnchor}
				/>
			) : null}
			{paneOpen ? (
				<EditPane
					schema={schema}
					selection={selected}
					tab={tab}
					onTabChange={showTab}
					onSelect={select}
					focusItem={focusItem}
					required={requiredInfo}
					deleteBlock={deleteBlock}
					layers={
						<LayersTree
							rows={layers}
							selectedKey={selectedKey}
							expandedKeys={expanded}
							onExpandedChange={setExpanded}
							onSelect={select}
							onDeselect={closePane}
							onMove={moveSelected}
							canDrop={canDrop}
							onDrop={dropBlock}
							focusRequest={treeFocus}
							onFocused={() => setTreeFocus(null)}
						/>
					}
					actions={{
						onMove: moveSelected,
						onDuplicate: duplicateSelected,
						onDelete: deleteSelected,
						onSelectParent: selectParent,
						onClose: closePane,
					}}
					renderAdd={(mode, label) =>
						addControl(
							`pane-${mode}`,
							insertTarget(schema, selected, mode),
							label,
							undefined,
						)
					}
					renderAddToSlot={(slot, label) =>
						selected &&
						addControl(
							`pane-slot-${slot}`,
							slotTarget(schema, selected, slot),
							label,
							undefined,
						)
					}
					onSetKey={(key, value) =>
						selected && apply(() => setKey(schema, selected, key, value))
					}
					onEdit={apply}
					onOpenCode={onOpenCode}
				/>
			) : null}
		</div>
	);
}
