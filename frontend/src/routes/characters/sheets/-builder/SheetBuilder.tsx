import { useState } from "react";
import { DesignCanvas } from "../-components/design-canvas";
import { SheetRenderer } from "../-components/SheetRenderer";
import { SheetValuesProvider } from "../-components/sheet-values";
import type { SheetSchema } from "../-components/types";
import styles from "./builder.module.css";
import type { ElementType } from "./descriptors";
import { Inspector } from "./Inspector";
import { Palette } from "./Palette";
import { isValidPath, type Layout, type NodePath, parentOf } from "./paths";
import { SelectionBar } from "./SelectionBar";
import { type InsertMode, insertTarget, newNode } from "./targets";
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
	const [armed, setArmed] = useState<InsertMode | null>(null);
	const [error, setError] = useState<string | null>(null);
	const history = useBuilderHistory(schema as SheetSchema, onChange);

	// An external edit (the Code tab) can leave the path pointing at nothing.
	let selected = selection;
	if (selection && !isValidPath(schema, selection)) {
		selected = null;
		setSelection(null);
		setArmed(null);
	}

	const select = (path: NodePath | null) => {
		// The canvas swallows mousedown, so focus stays in an inspector field that
		// would otherwise be unmounted without ever committing its edit.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		setSelection(path);
		setArmed(null);
		setError(null);
	};

	const apply = (run: () => OpResult) => {
		try {
			const result = run();
			history.commit(result.schema);
			setSelection(result.selection);
			setArmed(null);
			setError(null);
		} catch (err) {
			if (!(err instanceof TreeOpError)) throw err;
			setError(err.message);
		}
	};

	const target = insertTarget(schema, selected, armed);
	const ref = selected ? parentOf(selected) : null;

	const insertType = (type: ElementType) =>
		apply(() =>
			insert(
				schema,
				target.parentPath,
				target.slot,
				target.index,
				newNode(schema, target, type),
			),
		);

	const hasElements = Array.isArray(schema.elements) && schema.elements.length > 0;

	return (
		<div className={styles["builder"]}>
			<aside className={styles["palette-pane"]}>
				<Palette
					schema={schema}
					target={target}
					armed={armed !== null}
					onInsert={insertType}
					onCancelArmed={() => setArmed(null)}
				/>
			</aside>
			<div className={styles["center-pane"]}>
				<SelectionBar
					schema={schema}
					selection={selected}
					canUndo={history.canUndo}
					canRedo={history.canRedo}
					onSelect={select}
					actions={{
						onUndo: history.undo,
						onRedo: history.redo,
						onInsertBefore: () => setArmed("before"),
						onInsertAfter: () => setArmed("after"),
						onMove: (delta) => selected && apply(() => move(schema, selected, delta)),
						onDuplicate: () => selected && apply(() => duplicate(schema, selected)),
						onDelete: () => selected && apply(() => remove(schema, selected)),
						onSelectParent: () => ref?.parentPath && select(ref.parentPath),
						onDeselect: () => select(null),
					}}
				/>
				{error ? (
					<div className="error" role="alert">
						{error}
					</div>
				) : null}
				{/* A press on bare canvas never reaches DesignCanvas's capture handler. */}
				{/* biome-ignore lint/a11y/useKeyWithClickEvents: Esc deselects (see SelectionBar) */}
				<section
					className={styles["canvas"]}
					aria-label="Sheet canvas"
					onClick={() => select(null)}
				>
					{hasElements ? (
						<SheetValuesProvider mode="edit">
							<DesignCanvas selected={selected} onSelect={select}>
								<SheetRenderer schema={schema as SheetSchema} design />
							</DesignCanvas>
						</SheetValuesProvider>
					) : (
						<p className={styles["canvas-empty"]}>
							This sheet is empty. Add a Section from the Elements list to start.
						</p>
					)}
				</section>
			</div>
			<aside className={styles["inspector-pane"]}>
				<Inspector
					schema={schema}
					selection={selected}
					onSetKey={(key, value) =>
						selected && apply(() => setKey(schema, selected, key, value))
					}
					onOpenCode={onOpenCode}
				/>
			</aside>
		</div>
	);
}
