import clsx from "clsx";
import { type CSSProperties, createContext, type ReactNode, useContext } from "react";

interface ColumnProps {
	className?: string;
	style?: CSSProperties;
	children?: ReactNode;
}

/** True only directly inside a `row` that lays out `column`s. */
export const InColumnRowContext = createContext(false);

// `width` is read by the parent `row` for its tracks; it never styles the column.
export function Column({ className, style, children }: ColumnProps) {
	const inRow = useContext(InColumnRowContext);
	if (!inRow && import.meta.env.DEV) {
		console.warn("[sheet] column outside a row; rendering it as a plain stack");
	}
	return (
		<div className={clsx("char-sheet-column", className)} style={style}>
			<InColumnRowContext.Provider value={false}>
				{children}
			</InColumnRowContext.Provider>
		</div>
	);
}
