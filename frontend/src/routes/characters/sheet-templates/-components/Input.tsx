import clsx from "clsx";
import { type ChangeEvent, type CSSProperties, useState } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { formatSigned } from "./formula";
import { LiveError } from "./LiveError";
import { useControlBinding, useLiveField } from "./sheet-values";
import { sizeClass } from "./style-allowlist";
import type { SheetSize } from "./types";
import {
	acceptsWholeNumberEdit,
	inputDefault,
	parseWholeNumber,
	storedWholeNumber,
} from "./whole-number";

interface InputProps extends DesignNodeProps {
	name: string;
	maxlength?: number;
	value_type?: "int" | "text";
	allow_negative?: boolean;
	format?: "number" | "signed";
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
	value_type: valueType,
	allow_negative: allowNegative,
	format,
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
		string | number | undefined
	>(name, inputDefault(defaultValue, valueType));
	const live = useLiveField(name, liveField, value);
	const wholeNumber = valueType === "int";
	// What was typed ("-", "007") can differ from what is stored; it is shown
	// until the field is left or the stored value changes some other way.
	const [draft, setDraft] = useState<{ text: string; value: unknown } | null>(null);
	const text =
		draft && Object.is(draft.value, value) ? draft.text : String(value ?? "");

	const change = (next: string | number) => {
		if (live.editable) live.begin();
		setValue(next);
	};

	const changeWholeNumber = (e: ChangeEvent<HTMLInputElement>) => {
		const field = e.target;
		const next = field.value;
		if (!acceptsWholeNumberEdit(text, next, allowNegative === true)) {
			const caret = (field.selectionStart ?? next.length) - next.length;
			field.value = text;
			field.setSelectionRange(text.length + caret, text.length + caret);
			return;
		}
		const stored = storedWholeNumber(next);
		setDraft({ text: next, value: stored ?? value });
		if (stored !== undefined) change(stored);
	};

	const commit = () => {
		if (live.editable) live.commit(value ?? "");
	};

	if (mode === "display" && !live.editable) {
		const signed =
			wholeNumber && format === "signed" ? parseWholeNumber(value) : undefined;
		return (
			<span
				id={domId}
				className={clsx(styles["value"], className)}
				style={style}
				data-sheet-node={sheetNode}
			>
				{signed === undefined ? (value ?? "") : formatSigned(signed)}
			</span>
		);
	}

	return (
		<>
			<input
				id={domId}
				name={name}
				type="text"
				// iOS number pads have no minus key.
				inputMode={wholeNumber && !allowNegative ? "numeric" : undefined}
				className={clsx(live.saving && styles["live--saving"], className) || undefined}
				style={style}
				data-sheet-node={sheetNode}
				maxLength={maxlength}
				value={text}
				onChange={wholeNumber ? changeWholeNumber : (e) => change(e.target.value)}
				onBlur={() => {
					setDraft(null);
					commit();
				}}
				onKeyDown={(e) => {
					if (e.key !== "Enter") return;
					setDraft(null);
					commit();
				}}
				aria-labelledby={ariaLabelledBy}
				aria-busy={live.saving || undefined}
				aria-invalid={live.error !== null || undefined}
			/>
			<LiveError error={live.error} />
		</>
	);
}
