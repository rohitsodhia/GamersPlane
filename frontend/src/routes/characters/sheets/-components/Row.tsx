import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import type { Orient } from "./style-allowlist";

interface RowProps extends DesignNodeProps {
	className?: string;
	style?: CSSProperties;
	orient: Orient;
	children?: ReactNode;
}

export function Row({
	className,
	style,
	orient,
	children,
	"data-sheet-node": sheetNode,
}: RowProps) {
	return (
		<div
			className={clsx(styles[`orient-${orient}`], className)}
			style={style}
			data-sheet-node={sheetNode}
		>
			{children}
		</div>
	);
}
