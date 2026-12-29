export type PathSegment = string | number;

/**
 * JSON path to an element, as alternating slot keys and indexes from the layout
 * root: `["elements", 0, "content", 2]`. A path to a slot's array (a "list
 * path") is the same without the trailing index.
 */
export type NodePath = readonly PathSegment[];

export const ROOT_SLOT = "elements";

/** Stable string for DOM attributes and React keys. */
export function pathKey(path: NodePath): string {
	return path.join(".");
}
