import clsx from "clsx";
import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { LiveError } from "./LiveError";
import { useControlBinding, useLiveField } from "./sheet-values";

interface CheckboxProps extends DesignNodeProps {
	name: string;
	default?: boolean;
	/** Editable in display mode too, saving on change (see `useLiveField`). */
	live?: boolean;
	className?: string;
	style?: CSSProperties;
}

/**
 * Renders a checkbox in edit mode and a read-only ✓ / — marker in display mode.
 * A repeater `header` cell above it is picked up as `aria-labelledby`.
 */
export function Checkbox({
	name,
	default: defaultValue,
	live: liveField,
	className,
	style,
	"data-sheet-node": sheetNode,
}: CheckboxProps) {
	const { domId, mode, ariaLabelledBy, value, setValue } = useControlBinding<
		boolean | undefined
	>(name, defaultValue);
	const live = useLiveField(name, liveField, value);
	const checked = value === true;

	return (
		<div
			className={clsx(styles["field"], styles["field--checkbox"], className)}
			style={style}
			data-sheet-node={sheetNode}
		>
			{mode === "display" && !live.editable ? (
				<span id={domId} className={styles["value"]}>
					{checked ? "✓" : "—"}
				</span>
			) : (
				<>
					<input
						id={domId}
						name={name}
						type="checkbox"
						className={live.saving ? styles["live--saving"] : undefined}
						checked={checked}
						onChange={(e) => {
							const next = e.target.checked;
							if (live.editable) live.begin();
							setValue(next);
							if (live.editable) live.commit(next);
						}}
						aria-labelledby={ariaLabelledBy}
						aria-busy={live.saving || undefined}
						aria-invalid={live.error !== null || undefined}
					/>
					<LiveError error={live.error} />
				</>
			)}
		</div>
	);
}
