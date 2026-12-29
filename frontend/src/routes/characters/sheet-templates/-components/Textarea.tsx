import clsx from "clsx";
import type { CSSProperties } from "react";
import Editor, { emptyContent } from "#/components/Editor";
import { TiptapContent } from "#/components/TiptapContent";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { LiveError } from "./LiveError";
import { useControlBinding, useGroupLabelId, useLiveField } from "./sheet-values";
import { plainTextValue, richTextValue } from "./textarea-value";

interface TextareaProps extends DesignNodeProps {
	name: string;
	rows?: number;
	maxlength?: number;
	default?: string;
	/**
	 * Editable in display mode too, saving on blur (see `useLiveField`). Not
	 * supported with `richtext`.
	 */
	live?: boolean;
	/**
	 * When true, the edit control is the full rich-text `Editor` (Tiptap) instead
	 * of a plain `<textarea>`, and the value is stored as a Tiptap JSON document
	 * rather than a string. `rows` / `maxlength` / `default` are ignored in this
	 * mode; display mode renders the document as formatted HTML.
	 */
	richtext?: boolean;
	className?: string;
	style?: CSSProperties;
}

/**
 * In display mode renders the stored text with newlines preserved. With
 * `richtext` it swaps the textarea for the shared `Editor` (see `RichTextarea`).
 */
export function Textarea(props: TextareaProps) {
	return props.richtext ? <RichTextarea {...props} /> : <PlainTextarea {...props} />;
}

function PlainTextarea({
	name,
	rows,
	maxlength,
	default: defaultValue,
	live: liveField,
	className,
	style,
	"data-sheet-node": sheetNode,
}: TextareaProps) {
	const {
		domId,
		mode,
		ariaLabelledBy,
		value: stored,
		setValue,
	} = useControlBinding<unknown>(name, defaultValue);
	const value = plainTextValue(stored);
	const live = useLiveField(name, liveField, value);

	if (mode === "display" && !live.editable) {
		return (
			<span
				id={domId}
				className={clsx(styles["value"], styles["value--multiline"], className)}
				style={style}
				data-sheet-node={sheetNode}
			>
				{value ?? ""}
			</span>
		);
	}

	return (
		<>
			<textarea
				id={domId}
				name={name}
				className={clsx(
					styles["textarea"],
					live.saving && styles["live--saving"],
					className,
				)}
				style={style}
				data-sheet-node={sheetNode}
				rows={rows}
				maxLength={maxlength}
				value={value ?? ""}
				onChange={(e) => {
					if (live.editable) live.begin();
					setValue(e.target.value);
				}}
				onBlur={() => live.editable && live.commit(value ?? "")}
				aria-labelledby={ariaLabelledBy}
				aria-busy={live.saving || undefined}
				aria-invalid={live.error !== null || undefined}
			/>
			<LiveError error={live.error} />
		</>
	);
}

function RichTextarea({
	name,
	className,
	style,
	"data-sheet-node": sheetNode,
}: TextareaProps) {
	const {
		domId,
		mode,
		ariaLabelledBy,
		value: stored,
		setValue,
	} = useControlBinding<unknown>(name);
	const value = richTextValue(stored);
	const groupLabelId = useGroupLabelId(name);

	return mode === "display" ? (
		<div
			id={domId}
			className={clsx(styles["value"], styles["value--richtext"], className)}
			style={style}
			data-sheet-node={sheetNode}
		>
			<TiptapContent content={value ?? emptyContent} />
		</div>
	) : (
		<div
			className={clsx(styles["textarea--richtext"], className)}
			style={style}
			data-sheet-node={sheetNode}
		>
			<Editor
				id={domId}
				value={value}
				onChange={setValue}
				ariaLabelledBy={ariaLabelledBy ?? groupLabelId}
			/>
		</div>
	);
}
