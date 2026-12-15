import clsx from "clsx";
import {
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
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
import { EditPane } from "./EditPane";
import { type PaneSide, paneSideFor } from "./pane-side";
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
	newNode,
	nodeLabel,
	slotTarget,
} from "./targets";
import {
	duplicate,
	insert,
	move,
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

// A click on bare page background closes the pane. Anything here is part of the
// builder or a control that does its own thing, and popovers portal out of it.
const KEEP_SELECTION_SELECTOR = [
	"[data-builder-pane]",
	"[data-sheet-node]",
	`[${SLOT_ATTR}]`,
	"button, a, input, select, textarea, label",
	"[role='dialog'], [role='menu'], [role='listbox'], [role='toolbar'], [role='alert']",
].join(", ");

const slotKeyAt = (target: EventTarget | null): string | null =>
	target instanceof Element
		? (target.closest(`[${SLOT_ATTR}]`)?.getAttribute(SLOT_ATTR) ?? null)
		: null;

export function SheetBuilder({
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
	const [paneSide, setPaneSide] = useState<PaneSide>("end");
	// The hook can't be skipped when a history is passed in, so it is created
	// regardless and left unused.
	const ownHistory = useBuilderHistory(schema as SheetSchema, onChange);
	const history = sharedHistory ?? ownHistory;
	// Tied to the layout it produced, so any later edit (even an undo) drops it.
	const [notice, setNotice] = useState<{ label: string; layout: string } | null>(null);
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

	let activeNotice = notice;
	if (notice && notice.layout !== serializeLayout(schema as SheetSchema)) {
		activeNotice = null;
		setNotice(null);
	}

	const select = (path: NodePath | null, item?: number) => {
		// The canvas swallows mousedown, so focus stays in an inspector field that
		// would otherwise be unmounted without ever committing its edit.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		setSelection(path);
		// A fresh object each time, so clicking the same label again refocuses it.
		setFocusItem(item === undefined ? null : { index: item });
		setOpenAdd(null);
		setError(null);
		setNotice(null);
	};

	const apply = (run: () => OpResult): OpResult | null => {
		try {
			const result = run();
			const lost = requiredLoss(schema, result.schema);
			if (lost) throw new TreeOpError(lost);
			history.commit(result.schema);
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

	const insertAt = (target: InsertTarget, entry: PaletteEntry) =>
		apply(() =>
			insert(
				schema,
				target.parentPath,
				target.slot,
				target.index,
				newNode(schema, target, entry),
			),
		);

	const selectedKey = selected ? pathKey(selected) : null;
	// Runs on a selection change only: re-measuring on reflow or typing would
	// make the pane jump under the cursor.
	useLayoutEffect(() => {
		if (selectedKey === null) return;
		const node = wrapRef.current?.querySelector(nodeSelector(selectedKey));
		if (!node) return;
		setPaneSide(paneSideFor(node.getBoundingClientRect(), window.innerWidth));
	}, [selectedKey]);

	const hasSelection = selected !== null;
	useEffect(() => {
		if (!hasSelection) return;
		// Not `click`: opening a react-aria popover makes the page inert on
		// pointerdown, so the click that follows is retargeted to <body>.
		const onPagePress = (e: globalThis.PointerEvent) => {
			if (!(e.target instanceof Element)) return;
			if (e.target.closest(KEEP_SELECTION_SELECTOR)) return;
			setSelection(null);
			setOpenAdd(null);
			setNotice(null);
		};
		document.addEventListener("pointerdown", onPagePress);
		return () => document.removeEventListener("pointerdown", onPagePress);
	}, [hasSelection]);

	const parent = selected ? parentOf(selected) : null;
	const moveSelected = (delta: -1 | 1) =>
		selected && apply(() => move(schema, selected, delta));
	const duplicateSelected = () => selected && apply(() => duplicate(schema, selected));
	const deleteSelected = () => {
		if (!selected) return;
		const node = getNode(schema, selected);
		const result = apply(() => remove(schema, selected));
		if (result && node) {
			setNotice({
				label: nodeLabel(node),
				layout: serializeLayout(result.schema as SheetSchema),
			});
		}
	};
	const selectParent = () => parent?.parentPath && select(parent.parentPath);

	useBuilderShortcuts(
		{
			onUndo: history.undo,
			onRedo: history.redo,
			onMove: moveSelected,
			onDuplicate: duplicateSelected,
			onDelete: deleteSelected,
			onDeselect: () => select(null),
		},
		{
			hasSelection: selected !== null,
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
	const selectedNode = selected ? getNode(schema, selected) : undefined;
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
		requiredNotice = `This sheet can't be published: ${clashes}. Rename or delete it first.`;
	} else if (missing.length > 0) {
		requiredNotice = `This sheet can't be published until it has ${missingText}.`;
	}

	return (
		<div className={styles["builder"]}>
			<BuilderToolbar
				canUndo={history.canUndo}
				canRedo={history.canRedo}
				onUndo={history.undo}
				onRedo={history.redo}
				addElement={addControl(
					TOOLBAR_ADD,
					insertTarget(schema, selected, null),
					"+ Add element",
					styles["add-button"],
				)}
			/>
			{activeNotice ? (
				// biome-ignore lint/a11y/useSemanticElements: a plain div keeps the notice's layout under our control
				<div role="status" className={styles["notice"]}>
					<span className={styles["notice-text"]}>Deleted {activeNotice.label}.</span>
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
					aria-label="Sheet canvas"
					onPointerDownCapture={onSlotPointerDown}
					onMouseDownCapture={onSlotPointerDown}
					onClickCapture={onSlotClick}
					onClick={() => select(null)}
				>
					{hasElements ? (
						<SheetValuesProvider mode="edit">
							<DesignCanvas selected={selected} onSelect={select}>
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
								This sheet is empty. Use Add element, or add the required fields above.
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
			{selected ? (
				<EditPane
					schema={schema}
					selection={selected}
					side={paneSide}
					onSelect={select}
					focusItem={focusItem}
					required={requiredInfo}
					deleteBlock={deleteBlock}
					actions={{
						onMove: moveSelected,
						onDuplicate: duplicateSelected,
						onDelete: deleteSelected,
						onSelectParent: selectParent,
						onClose: () => select(null),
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
						addControl(
							`pane-slot-${slot}`,
							slotTarget(schema, selected, slot),
							label,
							undefined,
						)
					}
					onSetKey={(key, value) => apply(() => setKey(schema, selected, key, value))}
					onEdit={apply}
					onOpenCode={onOpenCode}
				/>
			) : null}
		</div>
	);
}
