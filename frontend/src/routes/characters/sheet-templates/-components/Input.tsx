import clsx from "clsx";
import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { LiveError } from "./LiveError";
import { useControlBinding, useLiveField } from "./sheet-values";
import { sizeClass } from "./style-allowlist";
import type { SheetSize } from "./types";

interface InputProps extends DesignNodeProps {
	name: string;
	maxlength?: number;
	default?: string | number;
	/** Editable in display mode too, saving on blur / Enter (see `useLiveField`). */
	live?: boolean;
	size?: SheetSize;
	className?: string;
	style?: CSSProperties;
}

/**
 * In display mode renders the stored value as static text, unless `live` and
 * the viewer can edit it: then it stays an input saving on blur or Enter.
 */
export function Input({
	name,
	maxlength,
	default: defaultValue,
	live: liveField,
	size,
	className: authorClassName,
	style,
	"data-sheet-node": sheetNode,
}: InputProps) {
	const className = clsx(
		sizeClass(size, `input "${name}"`) ?? styles["size-full"],
		authorClassName,
	);
	const { domId, mode, ariaLabelledBy, value, setValue } = useControlBinding<
		string | undefined
	>(name, defaultValue != null ? String(defaultValue) : undefined);
	const live = useLiveField(name, liveField, value);

	if (mode === "display" && !live.editable) {
		return (
			<span
				id={domId}
				className={clsx(styles["value"], className)}
				style={style}
				data-sheet-node={sheetNode}
			>
				{value ?? ""}
			</span>
		);
	}

	return (
		<>
			<input
				id={domId}
				name={name}
				type="text"
				className={clsx(live.saving && styles["live--saving"], className) || undefined}
				style={style}
				data-sheet-node={sheetNode}
				maxLength={maxlength}
				value={value ?? ""}
				onChange={(e) => {
					if (live.editable) live.begin();
					setValue(e.target.value);
				}}
				onBlur={() => live.editable && live.commit(value ?? "")}
				onKeyDown={(e) => {
					if (e.key === "Enter" && live.editable) live.commit(value ?? "");
				}}
				aria-labelledby={ariaLabelledBy}
				aria-busy={live.saving || undefined}
				aria-invalid={live.error !== null || undefined}
			/>
			<LiveError error={live.error} />
		</>
	);
}
