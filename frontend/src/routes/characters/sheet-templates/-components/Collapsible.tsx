import clsx from "clsx";
import {
	type CSSProperties,
	type ReactNode,
	useContext,
	useSyncExternalStore,
} from "react";
import { InTableContext } from "./cell-align";
import styles from "./char-sheet.module.css";
import { holdsNothing } from "./collapsible-empty";
import { useCollapsible } from "./collapsible-scope";
import { DesignContext, type DesignNodeProps } from "./design-node";
import {
	useScope,
	useSheetMode,
	useSheetStore,
	useSheetSubscribe,
} from "./sheet-values";
import type { SheetElement } from "./types";

interface CollapsibleProps extends DesignNodeProps {
	name: string;
	collapsed?: boolean;
	/** The content as authored, to tell whether any of it is filled in. */
	nodes: SheetElement[];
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
	nodes,
	className,
	style,
	children,
	"data-sheet-node": sheetNode,
}: CollapsibleProps) {
	const store = useSheetStore();
	const scope = useScope();
	const reading = useSheetMode() === "display";
	const design = useContext(DesignContext);
	const subscribe = useSheetSubscribe();
	const readEmpty = () =>
		reading && !design && holdsNothing(nodes, scope, (path) => store.get(path));
	const empty = useSyncExternalStore(subscribe, readEmpty, readEmpty);
	const { open, bodyId } = useCollapsible(name, collapsed, empty);

	if (import.meta.env.DEV && !name) {
		console.warn("[sheet] collapsible has no `name`; nothing can toggle it");
	}

	if (empty) return null;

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
