import clsx from "clsx";
import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";
import { useCollapsibleToggle } from "./collapsible-scope";
import type { DesignNodeProps } from "./design-node";

interface CollapsibleToggleProps extends DesignNodeProps {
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
	"data-sheet-node": sheetNode,
}: CollapsibleToggleProps) {
	const { open, bodyId, empty, toggle } = useCollapsibleToggle(target);
	return (
		<button
			type="button"
			className={clsx(
				styles["collapsible-toggle"],
				empty && styles["collapsible-toggle--empty"],
				className,
			)}
			style={style}
			data-sheet-node={sheetNode}
			aria-expanded={open}
			aria-controls={bodyId}
			onClick={toggle}
		>
			{label}
		</button>
	);
}
