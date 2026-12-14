import {
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { Button } from "react-aria-components";
import { DesignCanvas, parsePathKey } from "../-components/design-canvas";
import { SheetRenderer } from "../-components/SheetRenderer";
import { SheetValuesProvider } from "../-components/sheet-values";
import type { SheetSchema } from "../-components/types";
import { AddElementPopover } from "./AddElementPopover";
import { BuilderToolbar } from "./BuilderToolbar";
import styles from "./builder.module.css";
import { type PaletteEntry, slotsOf } from "./descriptors";
import { EditPane } from "./EditPane";
import {
	getNode,
	isValidPath,
	type Layout,
	type NodePath,
	parentOf,
	pathKey,
} from "./paths";
import { SelectionHandles } from "./SelectionHandles";
import {
	type InsertMode,
	type InsertTarget,
	insertTarget,
	newNode,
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
import { useBuilderHistory } from "./use-builder-history";
import { useBuilderShortcuts } from "./use-builder-shortcuts";

const SLOT_ATTR = "data-add-slot";
const TOOLBAR_ADD = "toolbar";

// A click on bare page background closes the pane. Anything here is part of the
// builder or a control that does its own thing, and popovers portal out of it.
const KEEP_SELECTION_SELECTOR = [
	"aside",
	"[data-sheet-node]",
	`[${SLOT_ATTR}]`,
	"button, a, input, select, textarea, label",
	"[role='dialog'], [role='menu'], [role='listbox'], [role='toolbar'], [role='alert']",
].join(", ");

const slotKeyAt = (target: EventTarget | null): string | null =>
	target instanceof Element
		? (target.closest(`[${SLOT_ATTR}]`)?.getAttribute(SLOT_ATTR) ?? null)
		: null;

const HANDLE_MODES: { mode: InsertMode; glyph: string; label: string }[] = [
	{ mode: "before", glyph: "↑+", label: "Add before" },
	{ mode: "after", glyph: "↓+", label: "Add after" },
	{ mode: "inside", glyph: "↳+", label: "Add inside" },
];

export function SheetBuilder({
	schema,
	onChange,
	onOpenCode,
}: {
	/** Any parsed layout, including `{}` and one with no `elements` yet. */
	schema: Layout;
	onChange: (next: SheetSchema) => void;
	onOpenCode?: () => void;
}) {
	const [selection, setSelection] = useState<NodePath | null>(null);
	const [focusItem, setFocusItem] = useState<{ index: number } | null>(null);
	// Which add popover is open: at most one, named by where it was opened.
	const [openAdd, setOpenAdd] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const history = useBuilderHistory(schema as SheetSchema, onChange);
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

	const select = (path: NodePath | null, item?: number) => {
		// The canvas swallows mousedown, so focus stays in an inspector field that
		// would otherwise be unmounted without ever committing its edit.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		setSelection(path);
		// A fresh object each time, so clicking the same label again refocuses it.
		setFocusItem(item === undefined ? null : { index: item });
		setOpenAdd(null);
		setError(null);
	};

	const apply = (run: () => OpResult) => {
		try {
			const result = run();
			history.commit(result.schema);
			setSelection(result.selection);
			setFocusItem(null);
			setOpenAdd(null);
			setError(null);
		} catch (err) {
			if (!(err instanceof TreeOpError)) throw err;
			setError(err.message);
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
		};
		document.addEventListener("pointerdown", onPagePress);
		return () => document.removeEventListener("pointerdown", onPagePress);
	}, [hasSelection]);

	const parent = selected ? parentOf(selected) : null;
	const moveSelected = (delta: -1 | 1) =>
		selected && apply(() => move(schema, selected, delta));
	const duplicateSelected = () => selected && apply(() => duplicate(schema, selected));
	const deleteSelected = () => selected && apply(() => remove(schema, selected));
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
			{error ? (
				<div className="error" role="alert">
					{error}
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
									renderEmptySlot={({ path, label }) => (
										<button
											type="button"
											className={styles["empty-add"]}
											{...{ [SLOT_ATTR]: pathKey(path) }}
										>
											{`+ Add to empty ${label}`}
										</button>
									)}
								/>
							</DesignCanvas>
						</SheetValuesProvider>
					) : (
						<p className={styles["canvas-empty"]}>
							This sheet is empty. Use "Add element" to add a Section or Row to start.
						</p>
					)}
				</section>
				{selected ? (
					<SelectionHandles wrapRef={wrapRef} nodeKey={pathKey(selected)}>
						{HANDLE_MODES.filter(({ mode }) => mode !== "inside" || hasSlot).map(
							({ mode, glyph, label }) =>
								addControl(
									`handle-${mode}`,
									insertTarget(schema, selected, mode),
									glyph,
									styles["handle"],
									label,
								),
						)}
					</SelectionHandles>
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
					onSelect={select}
					focusItem={focusItem}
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
					onSetKey={(key, value) => apply(() => setKey(schema, selected, key, value))}
					onOpenCode={onOpenCode}
				/>
			) : null}
		</div>
	);
}
