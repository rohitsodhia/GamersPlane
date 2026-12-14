import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import type { Orient } from "./style-allowlist";

interface ColumnProps extends DesignNodeProps {
	className?: string;
	style?: CSSProperties;
	orient: Orient;
	/** Pre-validated length; the stylesheet supplies the default. */
	width?: string;
	/** Pre-validated; the stylesheet supplies the default. */
	grow?: number;
	children?: ReactNode;
}

export const COLUMN_WIDTH_VAR = "--char-sheet-column-width";
export const COLUMN_GROW_VAR = "--char-sheet-column-grow";

export function Column({
	className,
	style,
	orient,
	width,
	grow,
	children,
	"data-sheet-node": sheetNode,
}: ColumnProps) {
	const vars: Record<string, string | number> = {};
	if (width != null) vars[COLUMN_WIDTH_VAR] = width;
	if (grow != null) vars[COLUMN_GROW_VAR] = grow;
	return (
		<div
			className={clsx(styles["column"], styles[`orient-${orient}`], className)}
			style={{ ...style, ...vars } as CSSProperties}
			data-sheet-node={sheetNode}
		>
			{children}
		</div>
	);
}
