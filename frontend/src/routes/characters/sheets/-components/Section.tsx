import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";

interface SectionProps {
	className?: string;
	style?: CSSProperties;
	children?: ReactNode;
}

export function Section({ className, style, children }: SectionProps) {
	return (
		<div className={clsx("char-sheet-section", className)} style={style}>
			{children}
		</div>
	);
}
