import clsx from "clsx";
import type { CSSProperties } from "react";
import { Select as RACSelect } from "#/components/Select";
import styles from "./char-sheet.module.css";
import { LiveError } from "./LiveError";
import { useControlBinding, useGroupLabel, useLiveField } from "./sheet-values";
import { sizeClass } from "./style-allowlist";
import type { SelectOption, SheetSize } from "./types";

interface SelectProps {
	name: string;
	values: SelectOption[];
	default?: string;
	/** Editable in display mode too, saving on change (see `useLiveField`). */
	live?: boolean;
	size?: SheetSize;
	className?: string;
	style?: CSSProperties;
}

type NormalizedOption = { value: string; label: string };

// Internal key for the "nothing chosen" row. RAC's Select has no native blank
// `<option>`, so an unset field needs a real list item to select; its id must
// not collide with a real option value, hence the sentinel. It maps to "" at
// every boundary (stored value, `default`, display lookup).
const BLANK = "\x00blank";

// Label for the blank row: a non-breaking space, not "". An empty label leaves
// the menu item with no line box, so it collapses to just its vertical padding.
const BLANK_LABEL = " ";

const normalize = (v: SelectOption): NormalizedOption =>
	typeof v === "string" ? { value: v, label: v } : v;

/**
 * `values` entries are a bare string (value === label) or a `{ value, label }`
 * pair. A blank row is prepended unless `default` selects one, so the field can
 * be unset again. Display mode renders the matching label.
 */
export function Select({
	name,
	values,
	default: defaultValue,
	live: liveField,
	size,
	className: authorClassName,
	style,
}: SelectProps) {
	const className = clsx(sizeClass(size, `select "${name}"`), authorClassName);
	const { domId, mode, ariaLabelledBy, value, setValue } = useControlBinding<
		string | undefined
	>(name, defaultValue);
	const live = useLiveField(name, liveField, value);
	const groupLabel = useGroupLabel(name);

	const options = values.map(normalize);

	if (
		import.meta.env.DEV &&
		defaultValue != null &&
		defaultValue !== "" &&
		!options.some((o) => o.value === defaultValue)
	) {
		console.warn(
			`[sheet] select "${name}": default "${defaultValue}" is not one of its values`,
		);
	}

	if (mode === "display" && !live.editable) {
		const label = options.find((o) => o.value === value)?.label ?? "";
		return (
			<span id={domId} className={clsx(styles["value"], className)} style={style}>
				{label}
			</span>
		);
	}

	const items =
		defaultValue == null || defaultValue === ""
			? [{ value: BLANK, label: BLANK_LABEL }, ...options]
			: options;

	return (
		<>
			<RACSelect
				id={domId}
				name={name}
				className={clsx(
					styles["select"],
					live.saving && styles["live--saving"],
					className,
				)}
				style={style}
				items={items}
				getId={(o) => o.value}
				getLabel={(o) => o.label}
				selectedId={value == null || value === "" ? BLANK : value}
				onChange={(id) => {
					const next = id === BLANK ? "" : id;
					if (live.editable) live.begin();
					setValue(next);
					if (live.editable) live.commit(next);
				}}
				ariaLabelledBy={ariaLabelledBy}
				ariaLabel={ariaLabelledBy ? undefined : groupLabel}
			/>
			<LiveError error={live.error} />
		</>
	);
}
