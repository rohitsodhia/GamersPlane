import clsx from "clsx";
import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";
import { useCollapsibleToggle } from "./collapsible-scope";

interface CollapsibleToggleProps {
	target: string;
	label: string;
	className?: string;
	style?: CSSProperties;
}

export function CollapsibleToggle({
	target,
	label,
	className,
	style,
}: CollapsibleToggleProps) {
	const { open, bodyId, toggle } = useCollapsibleToggle(target);
	return (
		<button
			type="button"
			className={clsx(styles["collapsible-toggle"], className)}
			style={style}
			aria-expanded={open}
			aria-controls={bodyId}
			onClick={toggle}
		>
			{label}
		</button>
	);
}
