import clsx from "clsx";
import type { CSSProperties } from "react";

interface HeaderProps {
	text: string;
	/** `false` opts out of the site-wide dark `headerbar` style, leaving a plain `<h2>`. */
	headerbar?: boolean;
	className?: string;
	style?: CSSProperties;
}

/**
 * A section heading. Carries no value and reads nothing from the value store,
 * so it has no edit / display split. It renders as the same dark heading bar
 * routes use elsewhere in the app; `headerbar: false` gives a plain `<h2>` for
 * sheets that want their own heading styling via `class`.
 */
export function Header({ text, headerbar = true, className, style }: HeaderProps) {
	return (
		<h2 className={clsx(headerbar && "headerbar hb-dark", className)} style={style}>
			{text}
		</h2>
	);
}
