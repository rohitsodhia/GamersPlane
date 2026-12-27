import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import type { Orient } from "./style-allowlist";

interface SectionProps extends DesignNodeProps {
	className?: string;
	style?: CSSProperties;
	orient: Orient;
	/** Pre-validated length; the stylesheet supplies the default. */
	width?: string;
	/** Pre-validated; the stylesheet supplies the default. */
	grow?: number;
	children?: ReactNode;
}

export const SECTION_WIDTH_VAR = "--char-sheet-section-width";
export const SECTION_GROW_VAR = "--char-sheet-section-grow";

export function Section({
	className,
	style,
	orient,
	width,
	grow,
	children,
	"data-sheet-node": sheetNode,
}: SectionProps) {
	const vars: Record<string, string | number> = {};
	if (width != null) vars[SECTION_WIDTH_VAR] = width;
	if (grow != null) vars[SECTION_GROW_VAR] = grow;
	const sized = width != null || grow != null;
	return (
		<div
			className={clsx(styles[`orient-${orient}`], sized && styles["sized"], className)}
			style={{ ...style, ...vars } as CSSProperties}
			data-sheet-node={sheetNode}
		>
			{children}
		</div>
	);
}
