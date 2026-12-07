import clsx from "clsx";
import type { CSSProperties } from "react";

interface HeaderProps {
	text: string;
	/** `false` opts out of the site-wide dark `headerbar` style, leaving a plain `<h2>`. */
	headerbar?: boolean;
	className?: string;
	style?: CSSProperties;
}

export function Header({ text, headerbar = true, className, style }: HeaderProps) {
	return (
		<h2 className={clsx(headerbar && "headerbar hb-dark", className)} style={style}>
			{text}
		</h2>
	);
}
