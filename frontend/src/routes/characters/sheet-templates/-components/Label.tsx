import clsx from "clsx";
import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { Rollable, type RollableChildProps } from "./Rollable";
import { useLabelDomId, useNodeDomId } from "./sheet-values";
import type { RollSpec } from "./types";

interface LabelProps extends DesignNodeProps {
	text: string;
	roll?: RollSpec;
	className?: string;
	style?: CSSProperties;
}

/**
 * Outside a group it renders with no `htmlFor`.
 */
export function Label({
	text,
	roll,
	className,
	style,
	"data-sheet-node": sheetNode,
}: LabelProps) {
	const htmlFor = useLabelDomId();
	const id = useNodeDomId();
	const render = (dom: RollableChildProps) => (
		<label
			id={id}
			htmlFor={htmlFor}
			className={clsx(styles["label"], dom.className)}
			style={dom.style}
			data-sheet-node={dom["data-sheet-node"]}
		>
			{text}
		</label>
	);

	if (roll == null) return render({ className, style, "data-sheet-node": sheetNode });
	return (
		<Rollable
			roll={roll}
			fallbackReason={text}
			className={className}
			style={style}
			data-sheet-node={sheetNode}
			isLabel
		>
			{render}
		</Rollable>
	);
}
