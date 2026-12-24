import clsx from "clsx";
import { useId } from "react";
import { Checkbox } from "#/components/Checkbox";
import { Select } from "#/components/Select";
import type { PbtaRollMode } from "#/queries/dice";
import { PBTA_ROLL_MODES, type PbtaFieldErrors, type PbtaFields } from "./pbta-roll";
import styles from "./RollControls.module.css";

function PbtaRollControls({
	value,
	onChange,
	errors,
}: {
	value: PbtaFields;
	onChange: (patch: Partial<PbtaFields>) => void;
	// Marks invalid fields; the owner shows the message.
	errors: PbtaFieldErrors;
}) {
	const id = useId();
	return (
		<div className={styles["controls"]}>
			<span className={styles["field"]}>
				<label htmlFor={`${id}-modifier`}>Modifier</label>
				{/* No numeric inputMode: phone number pads have no minus sign. */}
				<input
					id={`${id}-modifier`}
					type="text"
					name="pbta_modifier"
					autoComplete="off"
					placeholder="0"
					aria-invalid={!!errors.roll}
					className={clsx(errors.roll && "field-invalid")}
					value={value.roll}
					onChange={(e) => onChange({ roll: e.target.value })}
				/>
			</span>
			<span className={styles["field"]}>
				<span id={`${id}-mode-label`}>Roll type</span>
				<Select
					id={`${id}-mode`}
					name="pbta_roll_mode"
					ariaLabelledBy={`${id}-mode-label`}
					items={PBTA_ROLL_MODES}
					getId={(item) => item.value}
					getLabel={(item) => item.label}
					selectedId={value.rollMode}
					onChange={(rollMode) => onChange({ rollMode: rollMode as PbtaRollMode })}
				/>
			</span>
			<span className={styles["field"]}>
				<Checkbox
					id={`${id}-advanced`}
					name="pbta_advanced"
					checked={value.advanced}
					onChange={(advanced) => onChange({ advanced })}
				/>
				<label htmlFor={`${id}-advanced`}>Advanced move</label>
			</span>
		</div>
	);
}

export default PbtaRollControls;
