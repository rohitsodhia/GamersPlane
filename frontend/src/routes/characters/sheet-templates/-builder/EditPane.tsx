import clsx from "clsx";
import { Fragment, type ReactNode } from "react";
import { Tabs } from "#/components/Tabs";
import type { SystemList } from "#/queries/autocomplete";
import { type NodePath, pathKey } from "../-components/node-path";
import styles from "./builder.module.css";
import { hasInspectorLists, Inspector, InspectorLists } from "./Inspector";
import { ProblemIcon } from "./ProblemIcon";
import { ancestorsOf, getNode, type Layout } from "./paths";
import { slotsOf } from "./placement";
import { LEVEL_LABELS } from "./problem-text";
import type { Problem } from "./problems";
import { REQUIRED_EXPLANATION, type RequiredName } from "./required";
import { type BlockActions, type InsertMode, nodeLabel } from "./targets";
import type { OpResult } from "./tree-ops";

export type PaneTab = "layers" | "block" | "settings" | "lists";

export interface PaneActions {
	onMove: (delta: -1 | 1) => void;
	onDuplicate: () => void;
	onDelete: () => void;
	onSelectParent: () => void;
	onClose: () => void;
}

function ProblemMessages({ problems }: { problems: readonly Problem[] }) {
	if (problems.length === 0) return null;
	return (
		<ul className={styles["problem-messages"]} aria-label="Problems with this block">
			{problems.map(({ level, message }) => (
				<li
					key={message}
					className={clsx(
						styles["field-warning"],
						level === "error" && styles["field-problem"],
					)}
				>
					<ProblemIcon level={level} />
					<span>
						<strong>{LEVEL_LABELS[level]}:</strong> {message}
					</span>
				</li>
			))}
		</ul>
	);
}

/**
 * A non-modal dock along the bottom for the selected block and the Layers tree: a
 * landmark (`complementary`), not a dialog, because focus is never trapped in it
 * and the canvas stays usable while it is open.
 */
export function EditPane({
	schema,
	selection,
	tab,
	onTabChange,
	actions,
	renderAdd,
	renderAddToSlot,
	onSelect,
	focusItem,
	required = null,
	block,
	onSetKey,
	onEdit,
	onOpenCode,
	layers,
	problems,
	systemLists,
}: {
	schema: Layout;
	systemLists?: readonly SystemList[];
	/** Every problem in the template; the pane shows the selection's. */
	problems: readonly Problem[];
	selection: NodePath | null;
	/** Must be `layers` when nothing is selected, since no other tab exists then. */
	tab: PaneTab;
	onTabChange: (tab: PaneTab) => void;
	/** The Layers tree. */
	layers: ReactNode;
	actions: PaneActions;
	/** The required field the selection is, or binds. */
	required?: RequiredName | null;
	/** What can be done with the selection; `null` with nothing selected. */
	block: BlockActions | null;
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
	const node = selection ? getNode(schema, selection) : undefined;
	const hasLists = node ? hasInspectorLists(node) : false;

	const crumbs = selection ? [...ancestorsOf(selection), selection] : [];

	const selectedKey = selection ? pathKey(selection) : null;
	const messages = (
		<ProblemMessages
			problems={problems.filter(
				({ path }) => path !== null && pathKey(path) === selectedKey,
			)}
		/>
	);

	const blockArea =
		node && block ? (
			<header className={styles["pane-header"]}>
				<div className={styles["pane-heading-group"]}>
					<h2 className={styles["pane-heading"]}>{nodeLabel(node)}</h2>
					{required ? <span className={styles["required-badge"]}>Required</span> : null}
				</div>
				{required ? (
					<p className={styles["field-note"]}>{REQUIRED_EXPLANATION}</p>
				) : null}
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
				<div
					className={styles["pane-actions"]}
					role="toolbar"
					aria-label="Block actions"
				>
					{block.inserts.map(({ mode, label }) => renderAdd(mode, label))}
					{slotsOf(node)
						.slice(1)
						.map((slot) =>
							renderAddToSlot(slot.key, `Add ${slot.label.toLowerCase()} cell`),
						)}
					{block.moves.map(({ delta, label, enabled }) => (
						<button
							key={delta}
							type="button"
							className={styles["compact-button"]}
							disabled={!enabled}
							onClick={() => actions.onMove(delta)}
						>
							{label}
						</button>
					))}
					<button
						type="button"
						className={styles["compact-button"]}
						disabled={!block.canDuplicate}
						onClick={actions.onDuplicate}
					>
						Duplicate
					</button>
					<button
						type="button"
						className={styles["compact-button"]}
						disabled={block.deleteBlock !== null}
						aria-describedby={block.deleteBlock ? "builder-delete-reason" : undefined}
						onClick={actions.onDelete}
					>
						Delete
					</button>
					<button
						type="button"
						className={styles["compact-button"]}
						disabled={!block.canSelectParent}
						onClick={actions.onSelectParent}
					>
						Select parent
					</button>
				</div>
				{block.deleteBlock ? (
					<p id="builder-delete-reason" className={styles["field-note"]}>
						{block.deleteBlock}
					</p>
				) : null}
			</header>
		) : null;

	const fieldsArea = selection ? (
		<div key={pathKey(selection)} className={styles["pane-fields"]}>
			<Inspector
				schema={schema}
				selection={selection}
				required={required}
				systemLists={systemLists}
				onSetKey={onSetKey}
				onEdit={onEdit}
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
		<aside className={styles["pane"]} aria-label="Edit block" data-builder-pane>
			<Tabs
				ariaLabel="Block sections"
				selectedId={tab}
				onChange={(id) => onTabChange(id as PaneTab)}
				tabBarEnd={
					<button
						type="button"
						className={styles["pane-close"]}
						aria-label="Close"
						onClick={actions.onClose}
					>
						×
					</button>
				}
				tabs={[
					{
						id: "layers",
						label: "Layers",
						content: (
							<div className={styles["pane-layers"]}>
								{node ? null : (
									<p className={styles["pane-empty"]}>Select a block to edit it.</p>
								)}
								{layers}
							</div>
						),
					},
					...(node
						? [
								{
									id: "block",
									label: "Block",
									content: (
										<>
											{messages}
											{blockArea}
										</>
									),
								},
								{
									id: "settings",
									label: "Settings",
									content: (
										<>
											{messages}
											{fieldsArea}
										</>
									),
								},
							]
						: []),
					...(listsArea
						? [
								{
									id: "lists",
									label: "Lists",
									content: (
										<>
											{messages}
											{listsArea}
										</>
									),
								},
							]
						: []),
				]}
			/>
		</aside>
	);
}
