import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import { InTableContext } from "./cell-align";
import styles from "./char-sheet.module.css";
import { useCollapsible } from "./collapsible-scope";
import type { DesignNodeProps } from "./design-node";

interface CollapsibleProps extends DesignNodeProps {
	name: string;
	collapsed?: boolean;
	className?: string;
	style?: CSSProperties;
	children?: ReactNode;
}

/**
 * Renders no trigger of its own: the toggle must sit outside the region so it
 * stays visible when closed. Open state lives in the nearest disclosure scope,
 * keyed by `name`. Closed is `inert` so its fields leave the tab order.
 */
export function Collapsible({
	name,
	collapsed = false,
	className,
	style,
	children,
	"data-sheet-node": sheetNode,
}: CollapsibleProps) {
	const { open, bodyId } = useCollapsible(name, collapsed);

	if (import.meta.env.DEV && !name) {
		console.warn("[sheet] collapsible has no `name`; nothing can toggle it");
	}

	return (
		<div
			className={clsx(styles["collapsible"], className)}
			style={style}
			data-sheet-node={sheetNode}
			data-open={open}
		>
			<div id={bodyId} className={styles["collapsible-body"]} inert={!open}>
				<div className={styles["collapsible-body-inner"]}>
					{/* In a table row it sits under the columns, not in one. */}
					<InTableContext.Provider value={false}>{children}</InTableContext.Provider>
				</div>
			</div>
		</div>
	);
}
