import type { SheetElement } from "../-components/types";

// The control types a group's label can wire to; mirrors the renderer's LABEL_TARGET_TYPES.
const BOUND_TYPES = new Set(["input", "textarea", "select", "checkbox"]);

const contentOf = (group: SheetElement): readonly SheetElement[] => {
	const content = (group as { content?: unknown }).content;
	return Array.isArray(content) ? (content as SheetElement[]) : [];
};

/** Index of a group's first `label` child, or -1. */
export function firstLabelIndex(group: SheetElement): number {
	return contentOf(group).findIndex((child) => child.type === "label");
}

/**
 * Index of the control a group's label is wired to: its only bound control, or
 * the one flagged `attach_label` when there are several. -1 when there is none
 * or the choice is ambiguous.
 */
export function boundControlIndex(group: SheetElement): number {
	const bound: number[] = [];
	contentOf(group).forEach((child, index) => {
		if (BOUND_TYPES.has(child.type)) bound.push(index);
	});
	if (bound.length === 1) return bound[0];
	const flagged = bound.filter(
		(index) =>
			(contentOf(group)[index] as { attach_label?: unknown }).attach_label === true,
	);
	return flagged.length === 1 ? flagged[0] : -1;
}

/**
 * A field name made from a label: lowercase ASCII letters, digits, and
 * underscores. Empty when nothing usable is left or the result would start with
 * a digit, so the caller keeps whatever name it has.
 */
export function slugName(label: string): string {
	const slug = label
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "");
	return /^[a-z]/.test(slug) ? slug : "";
}

/** What a freshly added field preset is named before its label is edited. */
export const PLACEHOLDER_NAME = /^(field|textarea|checkbox|select)(_\d+)?$/;

const tokensOf = (cls: string | undefined) => (cls ?? "").split(/\s+/).filter(Boolean);

export const hasClassToken = (cls: string | undefined, token: string) =>
	tokensOf(cls).includes(token);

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
