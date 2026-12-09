import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import styles from "./char-sheet.module.css";
import type { Orient } from "./style-allowlist";

interface RowProps {
	className?: string;
	style?: CSSProperties;
	orient: Orient;
	children?: ReactNode;
}

export function Row({ className, style, orient, children }: RowProps) {
	return (
		<div className={clsx(styles[`orient-${orient}`], className)} style={style}>
			{children}
		</div>
	);
}
