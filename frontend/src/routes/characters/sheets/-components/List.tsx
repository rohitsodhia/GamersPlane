import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { ListModeProvider } from "./loop-context";
import type { ListMarker } from "./types";

interface ListProps extends DesignNodeProps {
	variant: "ordered" | "unordered";
	marker?: ListMarker;
	className?: string;
	style?: CSSProperties;
	children?: ReactNode;
}

/**
 * Provides `ListModeProvider` so a `loop` inside emits one `<li>` per iteration.
 */
export function List({
	variant,
	marker,
	className,
	style,
	children,
	"data-sheet-node": sheetNode,
}: ListProps) {
	const Tag = variant === "ordered" ? "ol" : "ul";
	const listStyle: CSSProperties | undefined = marker
		? { ...style, listStyleType: marker }
		: style;
	return (
		<ListModeProvider>
			<Tag
				className={clsx(styles["list"], className)}
				style={listStyle}
				data-sheet-node={sheetNode}
			>
				{children}
			</Tag>
		</ListModeProvider>
	);
}
