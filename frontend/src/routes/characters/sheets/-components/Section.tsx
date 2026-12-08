import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import type { Orient } from "./style-allowlist";

interface SectionProps {
	className?: string;
	style?: CSSProperties;
	orient: Orient;
	children?: ReactNode;
}

export function Section({ className, style, orient, children }: SectionProps) {
	return (
		<div
			className={clsx("char-sheet-section", `char-sheet-orient-${orient}`, className)}
			style={style}
		>
			{children}
		</div>
	);
}
