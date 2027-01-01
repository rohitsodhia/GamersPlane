import clsx from "clsx";
import type { CSSProperties } from "react";
import type { DesignNodeProps } from "./design-node";

interface HeaderProps extends DesignNodeProps {
	text: string;
	/** `false` opts out of the site-wide dark `headerbar` style, leaving a plain `<h2>`. */
	headerbar?: boolean;
	/** Read by the renderer, which adds margins to the section content after the bar. */
	margin_content?: boolean;
	className?: string;
	style?: CSSProperties;
}

export function Header({
	text,
	headerbar = true,
	className,
	style,
	"data-sheet-node": sheetNode,
}: HeaderProps) {
	return (
		<h2
			className={clsx(headerbar && "headerbar hb-dark", className)}
			style={style}
			data-sheet-node={sheetNode}
		>
			{text}
		</h2>
	);
}
