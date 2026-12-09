import clsx from "clsx";
import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";

interface StaticTextProps {
	text: string;
	className?: string;
	style?: CSSProperties;
}

export function StaticText({ text, className, style }: StaticTextProps) {
	return (
		<span className={clsx(styles["text"], className)} style={style}>
			{text}
		</span>
	);
}
