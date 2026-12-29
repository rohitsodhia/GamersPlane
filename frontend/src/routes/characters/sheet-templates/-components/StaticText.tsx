import clsx from "clsx";
import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { useNodeDomId } from "./sheet-values";

interface StaticTextProps extends DesignNodeProps {
	text: string;
	className?: string;
	style?: CSSProperties;
}

export function StaticText({
	text,
	className,
	style,
	"data-sheet-node": sheetNode,
}: StaticTextProps) {
	const id = useNodeDomId();
	return (
		<span
			id={id}
			className={clsx(styles["text"], className)}
			style={style}
			data-sheet-node={sheetNode}
		>
			{text}
		</span>
	);
}
