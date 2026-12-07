import clsx from "clsx";
import type { CSSProperties } from "react";

interface StaticTextProps {
	text: string;
	className?: string;
	style?: CSSProperties;
}

export function StaticText({ text, className, style }: StaticTextProps) {
	return (
		<span className={clsx("char-sheet-text", className)} style={style}>
			{text}
		</span>
	);
}
