import { createContext } from "react";

/** True inside a design-mode renderer, for nodes that aren't tagged themselves. */
export const DesignContext = createContext(false);

export const SHEET_NODE_ATTR = "data-sheet-node";

/** Design mode: a template grid row's index in `items`, stamped on the row wrapper. */
export const GRID_ITEM_ATTR = "data-grid-item";

/**
 * Set by the renderer only in design mode; every component spreads it onto the
 * root element the CSS treats as the node.
 */
export interface DesignNodeProps {
	"data-sheet-node"?: string;
}
