import { Fragment, useEffect } from "react";
import { ActionsMenu } from "#/components/ActionsMenu";
import styles from "./builder.module.css";
import {
	ancestorsOf,
	getAt,
	getNode,
	type Layout,
	type NodePath,
	parentOf,
} from "./paths";
import { nodeLabel } from "./targets";

export interface SelectionActions {
	onUndo: () => void;
	onRedo: () => void;
	onInsertBefore: () => void;
	onInsertAfter: () => void;
	onMove: (delta: -1 | 1) => void;
	onDuplicate: () => void;
	onDelete: () => void;
	onSelectParent: () => void;
	onDeselect: () => void;
}

// A shortcut must never swallow typing, a native undo, or a menu's own keys.
const TYPING_TARGET =
	'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="menu"], [role="listbox"]';

function useBuilderShortcuts(
	actions: SelectionActions,
	state: { hasSelection: boolean; canUndo: boolean; canRedo: boolean },
) {
	// Re-attached every render so the handler always sees the latest actions.
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.defaultPrevented) return;
			if (e.target instanceof Element && e.target.closest(TYPING_TARGET)) return;
			const mod = e.ctrlKey || e.metaKey;
			const key = e.key.toLowerCase();
			const run = (enabled: boolean, action: () => void) => {
				if (!enabled) return;
				e.preventDefault();
				action();
			};

			if (mod && !e.altKey && key === "z") {
				run(
					e.shiftKey ? state.canRedo : state.canUndo,
					e.shiftKey ? actions.onRedo : actions.onUndo,
				);
			} else if (mod && !e.altKey && !e.shiftKey && key === "d") {
				run(state.hasSelection, actions.onDuplicate);
			} else if (e.altKey && !mod && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
				run(state.hasSelection, () => actions.onMove(e.key === "ArrowUp" ? -1 : 1));
			} else if (!mod && !e.altKey && (e.key === "Delete" || e.key === "Backspace")) {
				run(state.hasSelection, actions.onDelete);
			} else if (e.key === "Escape" && !mod && !e.altKey) {
				run(state.hasSelection, actions.onDeselect);
			}
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	});
}

export function SelectionBar({
	schema,
	selection,
	canUndo,
	canRedo,
	actions,
	onSelect,
}: {
	schema: Layout;
	selection: NodePath | null;
	canUndo: boolean;
	canRedo: boolean;
	actions: SelectionActions;
	onSelect: (path: NodePath) => void;
}) {
	useBuilderShortcuts(actions, { hasSelection: selection !== null, canUndo, canRedo });

	const ref = selection ? parentOf(selection) : null;
	const siblings = ref
		? getAt(schema, selection ? selection.slice(0, -1) : [])
		: undefined;
	const siblingCount = Array.isArray(siblings) ? siblings.length : 0;
	const none = selection === null;

	const crumbs = selection ? [...ancestorsOf(selection), selection] : [];

	return (
		<div className={styles["selection-bar"]} role="toolbar" aria-label="Selection">
			<nav className={styles["crumbs"]} aria-label="Selected element">
				{crumbs.length === 0 ? (
					<span className={styles["crumbs-empty"]}>Nothing selected</span>
				) : (
					crumbs.map((path, i) => {
						const node = getNode(schema, path);
						if (!node) return null;
						const last = i === crumbs.length - 1;
						return (
							<Fragment key={path.join(".")}>
								{i > 0 ? <span aria-hidden="true">›</span> : null}
								{last ? (
									<span aria-current="true" className={styles["crumb-current"]}>
										{nodeLabel(node)}
									</span>
								) : (
									<button
										type="button"
										className="link-btn"
										onClick={() => onSelect(path)}
									>
										{nodeLabel(node)}
									</button>
								)}
							</Fragment>
						);
					})
				)}
			</nav>
			<div className={styles["bar-tools"]}>
				<button type="button" disabled={!canUndo} onClick={actions.onUndo}>
					Undo
				</button>
				<button type="button" disabled={!canRedo} onClick={actions.onRedo}>
					Redo
				</button>
				<ActionsMenu
					label="Block actions"
					icon={
						<span className={styles["more-icon"]} aria-hidden="true">
							⋯
						</span>
					}
					actions={[
						{
							label: "Insert before",
							onAction: actions.onInsertBefore,
							disabled: none,
						},
						{ label: "Insert after", onAction: actions.onInsertAfter, disabled: none },
						{
							label: "Move up",
							onAction: () => actions.onMove(-1),
							disabled: none || (ref?.index ?? 0) === 0,
						},
						{
							label: "Move down",
							onAction: () => actions.onMove(1),
							disabled: none || (ref?.index ?? 0) >= siblingCount - 1,
						},
						{ label: "Duplicate", onAction: actions.onDuplicate, disabled: none },
						{ label: "Delete", onAction: actions.onDelete, disabled: none },
						{
							label: "Select parent",
							onAction: actions.onSelectParent,
							disabled: none || ref?.parentPath == null,
						},
					]}
				/>
			</div>
		</div>
	);
}
