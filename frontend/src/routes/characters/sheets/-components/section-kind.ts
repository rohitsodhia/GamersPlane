import type { SectionElement } from "./types";

export type SectionKind = "section" | "row" | "column";

/**
 * What a section reads as to a person: a horizontal one is a row, a sized one
 * (`width` or `grow`) is a column, anything else a plain section.
 */
export function sectionKind(node: SectionElement): SectionKind {
	if (node.orient_children === "horizontal") return "row";
	if (node.width != null || node.grow != null) return "column";
	return "section";
}
