import { Fragment, type ReactNode } from "react";
import styles from "./builder.module.css";
import { slotsOf } from "./descriptors";
import { Inspector } from "./Inspector";
import {
	ancestorsOf,
	getAt,
	getNode,
	type Layout,
	type NodePath,
	parentOf,
	pathKey,
} from "./paths";
import { type InsertMode, nodeLabel } from "./targets";

export interface PaneActions {
	onMove: (delta: -1 | 1) => void;
	onDuplicate: () => void;
	onDelete: () => void;
	onSelectParent: () => void;
	onClose: () => void;
}

/**
 * A non-modal side panel for the selected block: a landmark (`complementary`),
 * not a dialog, because focus is never trapped in it and the canvas stays
 * usable while it is open.
 */
export function EditPane({
	schema,
	selection,
	actions,
	renderAdd,
	onSelect,
	focusItem,
	onSetKey,
	onOpenCode,
}: {
	schema: Layout;
	selection: NodePath;
	actions: PaneActions;
	renderAdd: (mode: InsertMode, label: string) => ReactNode;
	onSelect: (path: NodePath) => void;
	/** The grid item whose label was clicked on the canvas; a new object per click. */
	focusItem?: { index: number } | null;
	onSetKey: (key: string, value: unknown) => void;
	onOpenCode?: () => void;
}) {
	const node = getNode(schema, selection);
	if (!node) return null;

	const ref = parentOf(selection);
	const siblings = getAt(schema, selection.slice(0, -1));
	const siblingCount = Array.isArray(siblings) ? siblings.length : 0;
	const crumbs = [...ancestorsOf(selection), selection];
	const isContainer = slotsOf(node).length > 0;

	return (
		<aside className={styles["pane"]} aria-label="Edit block">
			<header className={styles["pane-header"]}>
				<div className={styles["pane-title"]}>
					<h2 className={styles["pane-heading"]}>{nodeLabel(node)}</h2>
					<button
						type="button"
						className={styles["pane-close"]}
						aria-label="Close"
						onClick={actions.onClose}
					>
						×
					</button>
				</div>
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
					{renderAdd("before", "Insert before")}
					{renderAdd("after", "Insert after")}
					{isContainer ? renderAdd("inside", "Add inside") : null}
					<button
						type="button"
						disabled={(ref?.index ?? 0) === 0}
						onClick={() => actions.onMove(-1)}
					>
						Move up
					</button>
					<button
						type="button"
						disabled={(ref?.index ?? 0) >= siblingCount - 1}
						onClick={() => actions.onMove(1)}
					>
						Move down
					</button>
					<button type="button" onClick={actions.onDuplicate}>
						Duplicate
					</button>
					<button type="button" onClick={actions.onDelete}>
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
			</header>
			<div key={pathKey(selection)} className={styles["pane-body"]}>
				<Inspector
					schema={schema}
					selection={selection}
					focusItem={focusItem}
					onSetKey={onSetKey}
					onOpenCode={onOpenCode}
				/>
			</div>
		</aside>
	);
}
