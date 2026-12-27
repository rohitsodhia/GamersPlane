import clsx from "clsx";
import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";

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
	return (
		<span
			className={clsx(styles["text"], className)}
			style={style}
			data-sheet-node={sheetNode}
		>
			{text}
		</span>
	);
}
