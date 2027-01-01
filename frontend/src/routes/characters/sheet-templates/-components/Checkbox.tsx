import clsx from "clsx";
import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { LiveError } from "./LiveError";
import { useControlBinding, useGroupLabelId, useLiveField } from "./sheet-values";

interface CheckboxProps extends DesignNodeProps {
	name: string;
	default?: boolean;
	/** Editable in display mode too, saving on change (see `useLiveField`). */
	live?: boolean;
	className?: string;
	style?: CSSProperties;
}

/**
 * Renders a checkbox in edit mode. In display mode: ✓ when checked, and nothing
 * to see when not (a `live` one shows — to those who can't change it). A
 * repeater `header` cell above it is picked up as `aria-labelledby`.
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
	const groupLabelId = useGroupLabelId(name);
	const labelIds = ariaLabelledBy ?? groupLabelId;

	const mark =
		checked || liveField ? (
			<span id={domId} className={styles["value"]}>
				{checked ? "✓" : "—"}
			</span>
		) : (
			// An `img` so that it can be named: by what labels the box, then itself.
			<span
				id={domId}
				className={styles["value"]}
				role="img"
				aria-label="Not checked"
				aria-labelledby={labelIds ? `${labelIds} ${domId}` : undefined}
			>
				<span className={styles["unchecked-mark"]} aria-hidden="true">
					✓
				</span>
			</span>
		);

	return (
		<div
			className={clsx(styles["field"], styles["field--checkbox"], className)}
			style={style}
			data-sheet-node={sheetNode}
		>
			{mode === "display" && !live.editable ? (
				mark
			) : (
				<>
					<input
						id={domId}
						name={name}
						type="checkbox"
						className={live.savingClass}
						checked={checked}
						onChange={(e) => {
							const next = e.target.checked;
							live.begin();
							setValue(next);
							live.commit(next);
						}}
						aria-labelledby={ariaLabelledBy}
						{...live.controlAria}
					/>
					<LiveError error={live.error} />
				</>
			)}
		</div>
	);
}
