import clsx from "clsx";
import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";
import { Rollable } from "./Rollable";
import { useLabelDomId } from "./sheet-values";
import type { RollSpec } from "./types";

interface LabelProps {
	text: string;
	roll?: RollSpec;
	className?: string;
	style?: CSSProperties;
}

/**
 * Outside a group it renders with no `htmlFor`.
 */
export function Label({ text, roll, className, style }: LabelProps) {
	const htmlFor = useLabelDomId();
	const render = (dom: { className?: string; style?: CSSProperties }) => (
		<label
			htmlFor={htmlFor}
			className={clsx(styles["label"], dom.className)}
			style={dom.style}
		>
			{text}
		</label>
	);

	if (roll == null) return render({ className, style });
	return (
		<Rollable
			roll={roll}
			fallbackReason={text}
			className={className}
			style={style}
			isLabel
		>
			{render}
		</Rollable>
	);
}
