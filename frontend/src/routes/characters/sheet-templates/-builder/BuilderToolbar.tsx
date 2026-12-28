import { RotateCcw, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./builder.module.css";

export function BuilderToolbar({
	canUndo,
	canRedo,
	onUndo,
	onRedo,
	addElement,
	layersOpen,
	onToggleLayers,
}: {
	canUndo: boolean;
	canRedo: boolean;
	onUndo: () => void;
	onRedo: () => void;
	addElement: ReactNode;
	layersOpen: boolean;
	onToggleLayers: () => void;
}) {
	return (
		<div className={styles["toolbar"]} role="toolbar" aria-label="Template builder">
			<div className={styles["toolbar-group"]}>
				{addElement}
				<button
					type="button"
					className={styles["layers-toggle"]}
					aria-pressed={layersOpen}
					onClick={onToggleLayers}
				>
					Layers
				</button>
			</div>
			<div className={styles["toolbar-group"]}>
				<button
					type="button"
					className={styles["history-button"]}
					disabled={!canUndo}
					onClick={onUndo}
				>
					<RotateCcw aria-hidden />
					Undo
				</button>
				<button
					type="button"
					className={styles["history-button"]}
					disabled={!canRedo}
					onClick={onRedo}
				>
					Redo
					<RotateCw aria-hidden />
				</button>
			</div>
		</div>
	);
}
