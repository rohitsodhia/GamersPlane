import { CONTROL_TYPES } from "../-components/control-types";
import type { SheetElement } from "../-components/types";
import { nameError } from "./names";

const contentOf = (group: SheetElement): readonly SheetElement[] => {
	const content = (group as { content?: unknown }).content;
	return Array.isArray(content) ? (content as SheetElement[]) : [];
};

export function firstLabelIndex(group: SheetElement): number {
	return contentOf(group).findIndex((child) => child.type === "label");
}

/** Whether `node` is of a type a group's label can wire to. */
export const isControl = (node: SheetElement) => CONTROL_TYPES.has(node.type);

/** Indexes of the group's direct children that its label could be wired to. */
export function controlIndexes(group: SheetElement): number[] {
	return contentOf(group).flatMap((child, index) => (isControl(child) ? [index] : []));
}

export const isLabelTarget = (group: SheetElement, index: number) =>
	(contentOf(group)[index] as { attach_label?: unknown }).attach_label === true;

/**
 * Index of the control a group's label is wired to: its only bound control, or
 * the one flagged `attach_label` when there are several. -1 when there is none
 * or the choice is ambiguous.
 */
export function boundControlIndex(group: SheetElement): number {
	const bound = controlIndexes(group);
	if (bound.length === 1) return bound[0];
	const flagged = bound.filter((index) => isLabelTarget(group, index));
	return flagged.length === 1 ? flagged[0] : -1;
}

export const isComputed = (node: SheetElement) =>
	node.type === "text" && node.formula != null;

/**
 * Index of the field whose saved name a group speaks for: the bound control, or,
 * in a group with no control, its only calculated field. -1 when neither.
 */
export function namedFieldIndex(group: SheetElement): number {
	if (controlIndexes(group).length > 0) return boundControlIndex(group);
	const computed = contentOf(group).flatMap((child, index) =>
		isComputed(child) ? [index] : [],
	);
	return computed.length === 1 ? computed[0] : -1;
}

/**
 * A field name made from a label: lowercase ASCII letters, digits, and
 * underscores. Empty when nothing usable is left or the result can't be a name,
 * so the caller keeps whatever name it has.
 */
export function slugName(label: string): string {
	const slug = label
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "");
	return nameError(slug) ? "" : slug;
}

/** What a freshly added field preset is named before its label is edited. */
export const PLACEHOLDER_NAME = /^(field|textarea|checkbox|select|calculated)(_\d+)?$/;

const tokensOf = (cls: string | undefined) => (cls ?? "").split(/\s+/).filter(Boolean);

export const hasClassToken = (cls: string | undefined, token: string) =>
	tokensOf(cls).includes(token);

/** Where a group's label is, going by its class tokens and what it sits in. */
export function labelPosition(
	cls: string | undefined,
	inRow: boolean,
): "above" | "beside" {
	if (hasClassToken(cls, "stacked")) return "above";
	if (hasClassToken(cls, "inline")) return "beside";
	return inRow ? "above" : "beside";
}

/** `cls` with `token` added or removed; `undefined` when no tokens remain. */
export function withClassToken(
	cls: string | undefined,
	token: string,
	on: boolean,
): string | undefined {
	const tokens = tokensOf(cls);
	if (tokens.includes(token) === on) return cls === "" ? undefined : cls;
	const next = on ? [...tokens, token] : tokens.filter((t) => t !== token);
	return next.length > 0 ? next.join(" ") : undefined;
}
