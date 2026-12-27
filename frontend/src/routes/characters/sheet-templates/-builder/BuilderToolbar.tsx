import type { ReactNode } from "react";
import styles from "./builder.module.css";

export function BuilderToolbar({
	canUndo,
	canRedo,
	onUndo,
	onRedo,
	addElement,
}: {
	canUndo: boolean;
	canRedo: boolean;
	onUndo: () => void;
	onRedo: () => void;
	addElement: ReactNode;
}) {
	return (
		<div className={styles["toolbar"]} role="toolbar" aria-label="Template builder">
			{addElement}
			<div className={styles["toolbar-history"]}>
				<button type="button" disabled={!canUndo} onClick={onUndo}>
					Undo
				</button>
				<button type="button" disabled={!canRedo} onClick={onRedo}>
					Redo
				</button>
			</div>
		</div>
	);
}
