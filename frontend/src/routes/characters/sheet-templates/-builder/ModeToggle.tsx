import styles from "./builder.module.css";
import { TEMPLATE_MODE_ORDER, TEMPLATE_MODES, type TemplateMode } from "./modes";

export function ModeToggle({
	mode,
	onChange,
}: {
	mode: TemplateMode;
	onChange: (mode: TemplateMode) => void;
}) {
	return (
		<div className={styles["mode-toggle"]}>
			<div className={styles["mode-buttons"]}>
				{TEMPLATE_MODE_ORDER.map((option) => (
					<button
						key={option}
						type="button"
						className={styles["mode-button"]}
						aria-pressed={mode === option}
						onClick={() => onChange(option)}
					>
						{TEMPLATE_MODES[option].label}
					</button>
				))}
			</div>
			<p className={styles["mode-note"]}>{TEMPLATE_MODES[mode].description}</p>
		</div>
	);
}
