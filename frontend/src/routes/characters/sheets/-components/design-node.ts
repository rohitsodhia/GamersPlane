export const SHEET_NODE_ATTR = "data-sheet-node";

/**
 * Set by the renderer only in design mode; every component spreads it onto the
 * root element the CSS treats as the node.
 */
export interface DesignNodeProps {
	"data-sheet-node"?: string;
}
