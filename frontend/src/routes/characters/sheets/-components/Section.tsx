import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import styles from "./char-sheet.module.css";
import type { Orient } from "./style-allowlist";

interface SectionProps {
	className?: string;
	style?: CSSProperties;
	orient: Orient;
	children?: ReactNode;
}

export function Section({ className, style, orient, children }: SectionProps) {
	return (
		<div className={clsx(styles[`orient-${orient}`], className)} style={style}>
			{children}
		</div>
	);
}
