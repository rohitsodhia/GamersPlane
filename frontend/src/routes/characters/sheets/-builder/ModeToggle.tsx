import styles from "./builder.module.css";
import { SHEET_MODE_ORDER, SHEET_MODES, type SheetMode } from "./modes";

export function ModeToggle({
	mode,
	onChange,
}: {
	mode: SheetMode;
	onChange: (mode: SheetMode) => void;
}) {
	return (
		<div className={styles["mode-toggle"]}>
			<div className={styles["mode-buttons"]}>
				{SHEET_MODE_ORDER.map((option) => (
					<button
						key={option}
						type="button"
						aria-pressed={mode === option}
						onClick={() => onChange(option)}
					>
						{SHEET_MODES[option].label}
					</button>
				))}
			</div>
			<p className={styles["mode-note"]}>{SHEET_MODES[mode].description}</p>
		</div>
	);
}
