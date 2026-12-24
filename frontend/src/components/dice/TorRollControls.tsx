import clsx from "clsx";
import { useId } from "react";
import { Checkbox } from "#/components/Checkbox";
import { Select } from "#/components/Select";
import type { TorFeatMode } from "#/queries/dice";
import styles from "./RollControls.module.css";
import {
	TOR_FEAT_MODES,
	TOR_MAX_SUCCESS_DICE,
	type TorFieldErrors,
	type TorFields,
} from "./tor-roll";

function TorRollControls({
	value,
	onChange,
	errors,
}: {
	value: TorFields;
	onChange: (patch: Partial<TorFields>) => void;
	// Marks invalid fields; the owner shows the message.
	errors: TorFieldErrors;
}) {
	const id = useId();
	const checkbox = (
		name: string,
		label: string,
		checked: boolean,
		onCheck: (checked: boolean) => void,
		disabled?: boolean,
	) => (
		<span className={styles["field"]}>
			<Checkbox
				id={`${id}-${name}`}
				name={name}
				checked={checked}
				onChange={onCheck}
				disabled={disabled}
			/>
			<label htmlFor={`${id}-${name}`}>{label}</label>
		</span>
	);

	return (
		<div className={styles["controls"]}>
			<span className={styles["field"]}>
				<label htmlFor={`${id}-success`}>Success dice</label>
				<input
					id={`${id}-success`}
					type="text"
					inputMode="numeric"
					name="tor_success_dice"
					autoComplete="off"
					aria-describedby={`${id}-success-note`}
					aria-invalid={!!errors.roll}
					className={clsx(styles["number"], errors.roll && "field-invalid")}
					value={value.roll}
					onChange={(e) => onChange({ roll: e.target.value })}
				/>
				<span id={`${id}-success-note`} className={styles["note"]}>
					0 to {TOR_MAX_SUCCESS_DICE}; 0 rolls the Feat die alone
				</span>
			</span>
			<span className={styles["field"]}>
				<span id={`${id}-feat-label`}>Feat die</span>
				<Select
					id={`${id}-feat`}
					name="tor_feat_mode"
					ariaLabelledBy={`${id}-feat-label`}
					items={TOR_FEAT_MODES}
					getId={(item) => item.value}
					getLabel={(item) => item.label}
					selectedId={value.featMode}
					onChange={(featMode) => onChange({ featMode: featMode as TorFeatMode })}
				/>
			</span>
			<span className={styles["checks"]}>
				{checkbox("tor_adversary", "Adversary", value.adversary, (adversary) =>
					onChange(adversary ? { adversary, miserable: false } : { adversary }),
				)}
				{checkbox(
					"tor_miserable",
					"Miserable",
					value.miserable,
					(miserable) => onChange({ miserable }),
					value.adversary,
				)}
				{checkbox("tor_weary", "Weary", value.weary, (weary) => onChange({ weary }))}
			</span>
			<span className={styles["field"]}>
				<label htmlFor={`${id}-target`}>Target number</label>
				<input
					id={`${id}-target`}
					type="text"
					inputMode="numeric"
					name="tor_target_number"
					autoComplete="off"
					aria-describedby={`${id}-target-note`}
					aria-invalid={!!errors.targetNumber}
					className={clsx(styles["target"], errors.targetNumber && "field-invalid")}
					value={value.targetNumber}
					onChange={(e) => onChange({ targetNumber: e.target.value })}
				/>
				<i id={`${id}-target-note`}>(Optional)</i>
			</span>
		</div>
	);
}

export default TorRollControls;
