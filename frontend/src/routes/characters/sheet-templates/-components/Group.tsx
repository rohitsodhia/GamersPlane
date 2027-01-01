import clsx from "clsx";
import { type CSSProperties, type ReactNode, useId } from "react";
import styles from "./char-sheet.module.css";
import type { DesignNodeProps } from "./design-node";
import { useRollable } from "./Rollable";
import { FieldDomIdContext } from "./sheet-values";
import type { RollSpec } from "./types";

interface GroupProps extends DesignNodeProps {
	className?: string;
	style?: CSSProperties;
	/**
	 * `name` of the child control the group's `label`(s) wire to. The renderer
	 * works this out from the schema (the sole bound control, or the one flagged
	 * `attach_label`); undefined when it can't be determined, in which case the
	 * labels render without an association.
	 */
	labelFor?: string;
	/** The group has a `label` child. */
	hasLabel?: boolean;
	/** Makes the whole group a rollable row (display mode only; see `RollSpec`). */
	roll?: RollSpec;
	/** The group's first `label` / `text` child's text: the roll's default reason. */
	rollReason?: string;
	children?: ReactNode;
}

/**
 * Mints one DOM id and publishes it with the owning control's `name`, so a
 * sibling `label` can target the control. Layout comes only from the author's
 * `class`/`styles` (e.g. `position: relative` with a `background-image` to
 * anchor absolutely positioned fields).
 */
export function Group({
	className,
	style,
	labelFor,
	hasLabel,
	roll,
	rollReason,
	children,
	"data-sheet-node": sheetNode,
}: GroupProps) {
	const id = useId();
	const labelId = hasLabel ? `${id}-label` : undefined;
	return (
		<FieldDomIdContext.Provider value={{ id, ownerName: labelFor, labelId }}>
			{roll == null ? (
				<div
					className={clsx(styles["group"], className)}
					style={style}
					data-sheet-node={sheetNode}
				>
					{children}
				</div>
			) : (
				<RollableGroup
					roll={roll}
					rollReason={rollReason ?? ""}
					className={className}
					style={style}
					data-sheet-node={sheetNode}
				>
					{children}
				</RollableGroup>
			)}
		</FieldDomIdContext.Provider>
	);
}

/**
 * A group with a `roll`: the whole row is the click target (forwarded to the
 * dice icon's action, except for clicks on its interactive children), and the
 * icon sits on the group's own box. In edit mode `useRollable` yields nothing
 * and this is the plain group.
 */
function RollableGroup({
	roll,
	rollReason,
	className,
	style,
	children,
	"data-sheet-node": sheetNode,
}: DesignNodeProps & {
	roll: RollSpec;
	rollReason: string;
	className?: string;
	style?: CSSProperties;
	children?: ReactNode;
}) {
	const rollable = useRollable(roll, rollReason, "right-middle");
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the click is a pointer convenience over the icon button, which is the keyboard / assistive-tech route
		// biome-ignore lint/a11y/useKeyWithClickEvents: see above
		<div
			className={clsx(styles["group"], rollable?.className, className)}
			style={{ ...style, ...rollable?.style }}
			onClick={rollable?.onClick}
			data-sheet-node={sheetNode}
		>
			{children}
			{rollable?.icon}
		</div>
	);
}
