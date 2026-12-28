import clsx from "clsx";
import { Fragment, type ReactNode, useState } from "react";
import { Tabs } from "#/components/Tabs";
import { useIsBreakpoint } from "#/hooks/use-is-breakpoint";
import styles from "./builder.module.css";
import { slotAxis, slotsOf } from "./descriptors";
import { hasInspectorLists, Inspector, InspectorLists } from "./Inspector";
import {
	ancestorsOf,
	getAt,
	getNode,
	type Layout,
	type NodePath,
	parentOf,
	pathKey,
} from "./paths";
import { REQUIRED_EXPLANATION, type RequiredName } from "./required";
import { type InsertMode, insideLabel, nodeLabel } from "./targets";
import type { OpResult } from "./tree-ops";

// Three side-by-side areas need about 54rem; below this they become tabs.
const NARROW_BREAKPOINT = 900;
// Layers adds a 16rem column to those.
const NARROW_BREAKPOINT_WITH_LAYERS = 1200;

type PaneTab = "layers" | "block" | "settings" | "lists";

export interface PaneActions {
	onMove: (delta: -1 | 1) => void;
	onDuplicate: () => void;
	onDelete: () => void;
	onSelectParent: () => void;
	onClose: () => void;
}

/**
 * A non-modal dock along the bottom for the selected block and the Layers tree: a
 * landmark (`complementary`), not a dialog, because focus is never trapped in it
 * and the canvas stays usable while it is open.
 */
export function EditPane({
	schema,
	selection,
	actions,
	renderAdd,
	renderAddToSlot,
	onSelect,
	focusItem,
	required = null,
	deleteBlock = null,
	onSetKey,
	onEdit,
	onOpenCode,
	layers = null,
}: {
	schema: Layout;
	selection: NodePath | null;
	/** The Layers tree, when it is turned on. */
	layers?: ReactNode;
	actions: PaneActions;
	/** The required field the selection is, or binds. */
	required?: RequiredName | null;
	/** Why Delete is unavailable, or `null` when it is. */
	deleteBlock?: string | null;
	renderAdd: (mode: InsertMode, label: string) => ReactNode;
	/** An Add control for one named slot of the selection, past the main one. */
	renderAddToSlot: (slot: string, label: string) => ReactNode;
	onSelect: (path: NodePath) => void;
	/** The grid item whose label was clicked on the canvas; a new object per click. */
	focusItem?: { index: number } | null;
	onSetKey: (key: string, value: unknown) => void;
	onEdit: (run: () => OpResult) => void;
	onOpenCode?: () => void;
}) {
	const hasLayers = Boolean(layers);
	const narrow = useIsBreakpoint(
		"max",
		hasLayers ? NARROW_BREAKPOINT_WITH_LAYERS : NARROW_BREAKPOINT,
	);
	const [tab, setTab] = useState<PaneTab>(() => {
		if (focusItem) return "lists";
		return hasLayers ? "layers" : "settings";
	});
	const [seenFocus, setSeenFocus] = useState(focusItem);
	const [seenLayers, setSeenLayers] = useState(hasLayers);
	const node = selection ? getNode(schema, selection) : undefined;
	const hasLists = node ? hasInspectorLists(node) : false;

	// A label clicked on the canvas edits in the lists area, which a tab hides.
	if (focusItem !== seenFocus) {
		setSeenFocus(focusItem);
		if (focusItem && hasLists) setTab("lists");
	}
	if (hasLayers !== seenLayers) {
		setSeenLayers(hasLayers);
		setTab(hasLayers ? "layers" : "settings");
	}
	if (tab === "lists" && node && !hasLists) setTab("settings");
	// The only tab with nothing selected, and picking a row mustn't leave it.
	if (!node && hasLayers && tab !== "layers") setTab("layers");

	if (!node && !hasLayers) return null;

	const ref = selection ? parentOf(selection) : null;
	const siblings = selection ? getAt(schema, selection.slice(0, -1)) : undefined;
	const siblingCount = Array.isArray(siblings) ? siblings.length : 0;
	const crumbs = selection ? [...ancestorsOf(selection), selection] : [];
	const isContainer = node ? slotsOf(node).length > 0 : false;
	const sideBySide = ref && slotAxis(schema, ref.parentPath, ref.slot) === "horizontal";

	const closeButton = (
		<button
			type="button"
			className={styles["pane-close"]}
			aria-label="Close"
			onClick={actions.onClose}
		>
			×
		</button>
	);

	const emptyHint = (
		<div className={narrow ? styles["pane-empty"] : undefined}>
			<p>Select a block to edit it.</p>
		</div>
	);

	const blockArea = node ? (
		<header className={styles["pane-header"]}>
			<div className={styles["pane-title"]}>
				<div className={styles["pane-heading-group"]}>
					<h2 className={styles["pane-heading"]}>{nodeLabel(node)}</h2>
					{required ? <span className={styles["required-badge"]}>Required</span> : null}
				</div>
				{narrow ? null : closeButton}
			</div>
			{required ? <p className={styles["field-note"]}>{REQUIRED_EXPLANATION}</p> : null}
			<nav className={styles["crumbs"]} aria-label="Selected element">
				{crumbs.map((path, i) => {
					const crumbNode = getNode(schema, path);
					if (!crumbNode) return null;
					const last = i === crumbs.length - 1;
					return (
						<Fragment key={pathKey(path)}>
							{i > 0 ? <span aria-hidden="true">›</span> : null}
							{last ? (
								<span aria-current="true" className={styles["crumb-current"]}>
									{nodeLabel(crumbNode)}
								</span>
							) : (
								<button
									type="button"
									className="link-btn"
									onClick={() => onSelect(path)}
								>
									{nodeLabel(crumbNode)}
								</button>
							)}
						</Fragment>
					);
				})}
			</nav>
			<div className={styles["pane-actions"]} role="toolbar" aria-label="Block actions">
				{renderAdd("before", sideBySide ? "Insert left" : "Insert before")}
				{renderAdd("after", sideBySide ? "Insert right" : "Insert after")}
				{isContainer ? renderAdd("inside", insideLabel(node)) : null}
				{slotsOf(node)
					.slice(1)
					.map((slot) =>
						renderAddToSlot(slot.key, `Add ${slot.label.toLowerCase()} cell`),
					)}
				<button
					type="button"
					disabled={
						(ref?.index ?? 0) === 0 ||
						(node.type === "grid_row" &&
							Array.isArray(siblings) &&
							siblings[(ref?.index ?? 0) - 1]?.type === "grid_header")
					}
					onClick={() => actions.onMove(-1)}
				>
					Move up
				</button>
				<button
					type="button"
					disabled={
						(ref?.index ?? 0) >= siblingCount - 1 || node.type === "grid_header"
					}
					onClick={() => actions.onMove(1)}
				>
					Move down
				</button>
				<button
					type="button"
					disabled={node.type === "grid_header"}
					onClick={actions.onDuplicate}
				>
					Duplicate
				</button>
				<button
					type="button"
					disabled={deleteBlock !== null}
					aria-describedby={deleteBlock ? "builder-delete-reason" : undefined}
					onClick={actions.onDelete}
				>
					Delete
				</button>
				<button
					type="button"
					disabled={ref?.parentPath == null}
					onClick={actions.onSelectParent}
				>
					Select parent
				</button>
			</div>
			{deleteBlock ? (
				<p id="builder-delete-reason" className={styles["field-note"]}>
					{deleteBlock}
				</p>
			) : null}
		</header>
	) : null;

	const fieldsArea = selection ? (
		<div key={pathKey(selection)} className={styles["pane-fields"]}>
			<Inspector
				schema={schema}
				selection={selection}
				focusItem={focusItem}
				required={required}
				withLists={false}
				onSetKey={onSetKey}
				onEdit={onEdit}
				onOpenCode={onOpenCode}
			/>
		</div>
	) : null;

	const listsArea =
		selection && hasLists ? (
			<div key={`lists-${pathKey(selection)}`} className={styles["pane-lists"]}>
				<InspectorLists
					schema={schema}
					selection={selection}
					focusItem={focusItem}
					onSetKey={onSetKey}
					onOpenCode={onOpenCode}
				/>
			</div>
		) : null;

	return (
		<aside
			className={clsx(
				styles["pane"],
				narrow ? styles["pane-tabbed"] : styles["pane-wide"],
			)}
			aria-label="Edit block"
			data-builder-pane
			data-has-lists={hasLists || undefined}
			data-has-layers={hasLayers || undefined}
			data-empty={!node || undefined}
		>
			{narrow ? (
				<Tabs
					ariaLabel="Block sections"
					selectedId={tab}
					onChange={(id) => setTab(id as PaneTab)}
					tabBarEnd={closeButton}
					tabs={[
						...(layers
							? [
									{
										id: "layers",
										label: "Layers",
										content: (
											<div className={styles["pane-layers"]}>
												{node ? null : emptyHint}
												{layers}
											</div>
										),
									},
								]
							: []),
						...(node
							? [
									{ id: "block", label: "Block", content: blockArea },
									{ id: "settings", label: "Settings", content: fieldsArea },
								]
							: []),
						...(listsArea ? [{ id: "lists", label: "Lists", content: listsArea }] : []),
					]}
				/>
			) : (
				<>
					{layers ? <div className={styles["pane-layers"]}>{layers}</div> : null}
					{node ? (
						<>
							{blockArea}
							{fieldsArea}
							{listsArea}
						</>
					) : (
						<div className={styles["pane-empty"]}>
							{emptyHint}
							{closeButton}
						</div>
					)}
				</>
			)}
		</aside>
	);
}
