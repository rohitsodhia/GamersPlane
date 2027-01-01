import clsx from "clsx";
import {
	type ChangeEvent,
	type CSSProperties,
	type InputHTMLAttributes,
	useContext,
	useState,
} from "react";
import { InTableContext } from "./cell-align";
import styles from "./char-sheet.module.css";
import { DesignContext, type DesignNodeProps } from "./design-node";
import { formatSigned } from "./formula";
import { LiveError } from "./LiveError";
import { SuggestingInput } from "./SuggestingInput";
import { useControlBinding, useLiveField, useSheetSystemId } from "./sheet-values";
import { sizeClass } from "./style-allowlist";
import type { SheetSize } from "./types";
import {
	acceptsWholeNumberEdit,
	inputDefault,
	parseWholeNumber,
	storedWholeNumber,
	wholeNumberSize,
} from "./whole-number";

interface InputProps extends DesignNodeProps {
	name: string;
	maxlength?: number;
	value_type?: "int" | "text";
	allow_negative?: boolean;
	format?: "number" | "signed";
	default?: string | number;
	/** Key of a system list to suggest from; see `SuggestingInput`. */
	autocomplete?: string;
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
	autocomplete: listKey,
	live: liveField,
	size,
	className: authorClassName,
	style,
	"data-sheet-node": sheetNode,
}: InputProps) {
	const inTable = useContext(InTableContext);
	const defaultSize =
		valueType === "int" && !inTable ? wholeNumberSize(maxlength) : "full";
	const authored = sizeClass(size, `input "${name}"`);
	// A labelled group side by side gives this a set width; the CSS decides where.
	const defaultText = !authored && valueType !== "int";
	const className = clsx(
		authored ?? styles[`size-${defaultSize}`],
		defaultText && styles["default-text"],
		defaultText && Number(maxlength) <= 20 && styles["default-text--short"],
		// The minimum width an automatic table holds a `full` whole number to.
		inTable &&
			!authored &&
			valueType === "int" &&
			styles[`int-${wholeNumberSize(maxlength)}`],
		authorClassName,
	);
	const { domId, mode, ariaLabelledBy, value, setValue } = useControlBinding<
		string | number | undefined
	>(name, inputDefault(defaultValue, valueType));
	const live = useLiveField(name, liveField, value);
	const wholeNumber = valueType === "int";
	const systemId = useSheetSystemId();
	const design = useContext(DesignContext);
	// What was typed ("-", "007") can differ from what is stored; it is shown
	// until the field is left or the stored value changes some other way.
	const [draft, setDraft] = useState<{ text: string; value: unknown } | null>(null);
	const text =
		draft && Object.is(draft.value, value) ? draft.text : String(value ?? "");

	const change = (next: string | number) => {
		live.begin();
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

	const commit = () => live.commit(value ?? "");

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

	const inputProps: InputHTMLAttributes<HTMLInputElement> & {
		value: string;
		"data-sheet-node"?: string;
	} = {
		id: domId,
		name,
		type: "text",
		// iOS number pads have no minus key.
		inputMode: wholeNumber && !allowNegative ? "numeric" : undefined,
		className: clsx(live.savingClass, className) || undefined,
		style,
		"data-sheet-node": sheetNode,
		maxLength: maxlength,
		value: text,
		onChange: wholeNumber ? changeWholeNumber : (e) => change(e.target.value),
		onBlur: () => {
			setDraft(null);
			commit();
		},
		onKeyDown: (e) => {
			if (e.key !== "Enter") return;
			setDraft(null);
			commit();
		},
		"aria-labelledby": ariaLabelledBy,
		...live.controlAria,
	};

	return (
		<>
			{listKey && systemId && !wholeNumber && !design ? (
				<SuggestingInput
					systemId={systemId}
					listKey={listKey}
					inputProps={inputProps}
					onPick={(term) => {
						change(term);
						live.commit(term);
					}}
				/>
			) : (
				<input {...inputProps} />
			)}
			<LiveError error={live.error} />
		</>
	);
}
