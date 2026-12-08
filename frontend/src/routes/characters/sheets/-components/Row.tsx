import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import { InColumnRowContext } from "./Column";

interface RowProps {
	className?: string;
	style?: CSSProperties;
	/** `grid-template-columns` tracks; absent for a row with no `column`s. */
	columns?: string;
	children?: ReactNode;
}

export const ROW_COLUMNS_VAR = "--char-sheet-row-cols";

export function Row({ className, style, columns, children }: RowProps) {
	const hasColumns = columns != null;
	return (
		<div
			className={clsx(
				"char-sheet-row",
				hasColumns && "char-sheet-row--columns",
				className,
			)}
			style={
				hasColumns ? ({ ...style, [ROW_COLUMNS_VAR]: columns } as CSSProperties) : style
			}
		>
			<InColumnRowContext.Provider value={hasColumns}>
				{children}
			</InColumnRowContext.Provider>
		</div>
	);
}
