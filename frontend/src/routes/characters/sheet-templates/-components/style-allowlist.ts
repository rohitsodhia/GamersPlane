// Validates and resolves an element's `styles` bag (see `types.ts`'s
// `StyleProp`) into real inline CSS. A sheet is user-authored content, so —
// this is a genuine allowlist: both the property and its value syntax are
// checked. Anything not covered here is dropped (DEV-warned), never
// forwarded to the DOM.

import type { CSSProperties } from "react";
import styles from "./char-sheet.module.css";
import type { SheetSize, StyleBundle, StyleProp } from "./types";

const NUMBER = String.raw`-?\d+(\.\d+)?`;
const LENGTH_RE = new RegExp(`^(${NUMBER}(px|rem|em|%|ch|vh|vw|ex)|0)$`);
const LENGTH_OR_AUTO_RE = new RegExp(`^(${NUMBER}(px|rem|em|%|ch|vh|vw|ex)|0|auto)$`);
const NONNEG_LENGTH_RE = /^(\d+(\.\d+)?(px|rem|em)|0)$/;
const isLength = (v: string) => LENGTH_RE.test(v);
export const isNonNegativeLength = (v: string) => NONNEG_LENGTH_RE.test(v);
const isLengthOrAuto = (v: string) => LENGTH_OR_AUTO_RE.test(v);
const FONT_SIZE_RE = /^(\d+(\.\d+)?(px|rem|em|%)|0)$/;
const isFontSize = (v: string) => FONT_SIZE_RE.test(v);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const RGB_COLOR_RE =
	/^rgba?\(\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/;
const HSL_COLOR_RE =
	/^hsla?\(\s*\d{1,3}\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/;
// Named colors ("red", "transparent", "currentColor", ...): a bare CSS ident.
// Not checked against the real color-name table — a made-up name just fails
// silently in the browser, same as any other invalid CSS value.
const NAMED_COLOR_RE = /^[a-zA-Z]+$/;
const isPlainColor = (v: string) =>
	HEX_COLOR_RE.test(v) ||
	RGB_COLOR_RE.test(v) ||
	HSL_COLOR_RE.test(v) ||
	NAMED_COLOR_RE.test(v);

const LIGHT_DARK_RE = /^light-dark\((.*)\)$/;
const isLightDark = (v: string) => {
	const m = LIGHT_DARK_RE.exec(v);
	if (!m) return false;
	const args = splitTopLevel(m[1], ",");
	return args.length === 2 && args.every(isPlainColor);
};
const isColor = (v: string) => isPlainColor(v) || isLightDark(v);

const isEnum =
	<T extends string>(values: readonly T[]) =>
	(v: string): v is T =>
		(values as readonly string[]).includes(v);

const isSpaceSeparated =
	(tokenOk: (t: string) => boolean, maxTokens: number) => (v: string) => {
		const tokens = splitTopLevel(v, " ");
		return tokens.length > 0 && tokens.length <= maxTokens && tokens.every(tokenOk);
	};

const BG_SIZE_KEYWORDS = ["cover", "contain", "auto"];
const BG_POSITION_KEYWORDS = ["left", "right", "center", "top", "bottom"];
const isBackgroundSize = isSpaceSeparated(
	(t) => BG_SIZE_KEYWORDS.includes(t) || isLength(t),
	2,
);
const isBackgroundPosition = isSpaceSeparated(
	(t) => BG_POSITION_KEYWORDS.includes(t) || isLength(t),
	2,
);

// `background-image` is the one property that reaches out to a URL, so beyond
// syntax it's scheme-checked: only https and same-site-relative paths, never
// `data:`/`javascript:`/anything else — a sheet shouldn't be able to turn into
// a tracking pixel (or worse) via an author-supplied image. A relative path
// must not start with `//` (protocol-relative, i.e. another host), and no
// backslash or whitespace is allowed anywhere (CSS unescapes `/\/host` to
// `//host`).
const BG_IMAGE_RE = /^url\((['"]?)(https:\/\/[^'")\\\s]+|\/(?!\/)[^'")\\\s]+)\1\)$/;
const isBackgroundImage = (v: string) => BG_IMAGE_RE.test(v.trim());

interface StyleRule {
	/** The real CSS property this maps to, camelCase (as React's `style` expects). */
	cssProperty: string;
	valid: (value: string) => boolean;
}

const STYLE_RULES: Record<StyleProp, StyleRule> = {
	position: { cssProperty: "position", valid: isEnum(["absolute", "relative"]) },
	left: { cssProperty: "left", valid: isLength },
	right: { cssProperty: "right", valid: isLength },
	top: { cssProperty: "top", valid: isLength },
	bottom: { cssProperty: "bottom", valid: isLength },
	width: { cssProperty: "width", valid: isLengthOrAuto },
	height: { cssProperty: "height", valid: isLengthOrAuto },
	padding: { cssProperty: "padding", valid: isSpaceSeparated(isLength, 4) },
	margin: {
		cssProperty: "margin",
		valid: isSpaceSeparated((t) => t === "auto" || isLength(t), 4),
	},
	"background-color": { cssProperty: "backgroundColor", valid: isColor },
	"background-image": { cssProperty: "backgroundImage", valid: isBackgroundImage },
	"background-size": { cssProperty: "backgroundSize", valid: isBackgroundSize },
	"background-position": {
		cssProperty: "backgroundPosition",
		valid: isBackgroundPosition,
	},
	"background-repeat": {
		cssProperty: "backgroundRepeat",
		valid: isEnum(["repeat", "repeat-x", "repeat-y", "no-repeat", "space", "round"]),
	},
	"border-width": { cssProperty: "borderWidth", valid: isSpaceSeparated(isLength, 4) },
	"border-style": {
		cssProperty: "borderStyle",
		valid: isSpaceSeparated(
			isEnum([
				"none",
				"solid",
				"dashed",
				"dotted",
				"double",
				"groove",
				"ridge",
				"inset",
				"outset",
			]),
			4,
		),
	},
	"border-color": { cssProperty: "borderColor", valid: isSpaceSeparated(isColor, 4) },
	"border-radius": {
		cssProperty: "borderRadius",
		valid: isSpaceSeparated(isLength, 4),
	},
	color: { cssProperty: "color", valid: isColor },
	"font-size": { cssProperty: "fontSize", valid: isFontSize },
	"font-weight": {
		cssProperty: "fontWeight",
		valid: isEnum([
			"normal",
			"bold",
			"bolder",
			"lighter",
			"100",
			"200",
			"300",
			"400",
			"500",
			"600",
			"700",
			"800",
			"900",
		]),
	},
	"font-style": {
		cssProperty: "fontStyle",
		valid: isEnum(["normal", "italic", "oblique"]),
	},
	"text-align": {
		cssProperty: "textAlign",
		valid: isEnum(["left", "right", "center", "justify", "start", "end"]),
	},
	"--char-sheet-label-col": {
		cssProperty: "--char-sheet-label-col",
		valid: isNonNegativeLength,
	},
};

/**
 * Why a declaration would have no effect, or `null`. `CSS.supports` catches what
 * the rules let through but the browser rejects (a made-up color name, a
 * negative padding).
 */
export function styleProblem(property: string, value: unknown): string | null {
	if (!Object.hasOwn(STYLE_RULES, property)) {
		return `"${property}" isn't allowed.`;
	}
	const valid =
		typeof value === "string" &&
		STYLE_RULES[property as StyleProp].valid(value) &&
		(globalThis.CSS?.supports?.(property, value) ?? true);
	return valid ? null : `"${String(value)}" isn't a valid "${property}".`;
}

/**
 * `position: "absolute"` gets `z-index: 5`; see `StyleProp` in `types.ts`.
 */
export function resolveStyles(
	styles: Partial<Record<StyleProp, string>> | undefined,
	context: string,
): CSSProperties | undefined {
	if (styles == null) return undefined;

	const resolved: Record<string, string> = {};
	for (const [key, value] of Object.entries(styles)) {
		const rule = Object.hasOwn(STYLE_RULES, key)
			? STYLE_RULES[key as StyleProp]
			: undefined;
		if (!rule || value == null) {
			if (import.meta.env.DEV) {
				console.warn(`[sheet] ${context}: style "${key}" is not allowed`);
			}
			continue;
		}
		if (typeof value !== "string" || !rule.valid(value)) {
			if (import.meta.env.DEV) {
				console.warn(
					`[sheet] ${context}: style "${key}" has an invalid value "${value}"`,
				);
			}
			continue;
		}
		resolved[rule.cssProperty] = value;
	}

	if (resolved.position === "absolute") resolved.zIndex = "5";
	// Automatic tables cap row labels wider than the label column, until an
	// author sets one.
	const labelCol = resolved["--char-sheet-label-col"];
	if (labelCol) resolved["--char-sheet-table-label-col"] = labelCol;
	if (resolved.textAlign) {
		// Table cells default their own alignment, which would otherwise beat one
		// inherited from a row. `start` / `end`, because flex alignment takes
		// those in places it won't take `left` / `right`.
		const logical: Record<string, string> = { left: "start", right: "end" };
		resolved["--char-sheet-author-align"] =
			logical[resolved.textAlign] ?? resolved.textAlign;
	}

	return Object.keys(resolved).length > 0 ? (resolved as CSSProperties) : undefined;
}

// A token that names a `classes` bundle never reaches the DOM (it expands to
// inline style). Every other author-supplied `class` token is rewritten to
// `char-sheet--<token>`, so it can only ever match a rule written for authors
// in `char-sheet.css`: no global or app class is reachable, and a token with
// no rule is simply inert. The charset check keeps a token from carrying
// anything but a plain class name.

const CLASS_TOKEN_RE = /^[a-z0-9_-]+$/;
const AUTHOR_CLASS_PREFIX = "char-sheet--";

/**
 * Each input string may hold several whitespace-separated tokens (a
 * `class_when` key can), so every entry is split and prefixed per token.
 */
export function prefixClassTokens(raw: Iterable<string>, context: string): string[] {
	const out: string[] = [];
	for (const group of raw) {
		for (const token of group.split(/\s+/).filter(Boolean)) {
			if (CLASS_TOKEN_RE.test(token)) {
				out.push(AUTHOR_CLASS_PREFIX + token);
			} else if (import.meta.env.DEV) {
				console.warn(
					`[sheet] ${context}: class "${token}" must be lowercase letters, digits, "-" or "_"; dropped`,
				);
			}
		}
	}
	return out;
}

/**
 * A `class` token naming a `bundles` entry contributes its properties; others
 * go through `prefixClassTokens`, so a bundle wins over a same-named utility.
 * Layering per property: earlier bundle < later bundle < the element's own
 * `styles`.
 */
export function resolveElementStyles(
	classAttr: string | undefined,
	ownStyles: StyleBundle | undefined,
	bundles: Record<string, StyleBundle> | undefined,
	context: string,
): { className?: string; style?: CSSProperties } {
	const looseTokens: string[] = [];
	const merged: Record<string, string | undefined> = {};

	for (const token of classAttr?.split(/\s+/).filter(Boolean) ?? []) {
		const bundle =
			bundles && Object.hasOwn(bundles, token) ? bundles[token] : undefined;
		if (bundle) Object.assign(merged, bundle);
		else looseTokens.push(token);
	}
	const utilityClasses = prefixClassTokens(looseTokens, context);
	if (ownStyles) Object.assign(merged, ownStyles);

	return {
		className: utilityClasses.length > 0 ? utilityClasses.join(" ") : undefined,
		style: resolveStyles(merged as StyleBundle, context),
	};
}

// `grid-template-columns` is deliberately NOT a `StyleProp` above — its value
// grammar (minmax / repeat / calc / custom-property soup) is far too open to
// validate as one style property. Instead a `columns` array is checked here one
// ENTRY AT A TIME (each entry is one whole track token — never whitespace-split)
// against a small, closed track vocabulary, then joined into a
// `grid-template-columns` string. Anything outside it — notably `calc()`, which
// is where nested-expression injection lives — is dropped with a DEV warning.

const FR_RE = /^\d+(?:\.\d+)?fr$/;
const CHAR_SHEET_VAR_RE = /^var\(--char-sheet-[a-z0-9-]+\)$/i;
const REPEAT_COUNT_RE = /^(?:auto-fill|auto-fit|[1-9]|[1-4]\d|50)$/;
const TRACK_KEYWORDS = new Set(["auto", "min-content", "max-content"]);

/** A non-negative `<length-percentage>` (reuses the length rule, bars a leading `-`). */
const isTrackLength = (v: string) => v === "0" || (isLength(v) && !v.startsWith("-"));

export function splitTopLevel(input: string, sep: "," | ";" | " "): string[] {
	const out: string[] = [];
	let depth = 0;
	let cur = "";
	for (const ch of input) {
		if (ch === "(") depth++;
		else if (ch === ")") depth = Math.max(0, depth - 1);
		if (depth === 0 && (sep === " " ? /\s/.test(ch) : ch === sep)) {
			if (cur.trim()) out.push(cur.trim());
			cur = "";
		} else {
			cur += ch;
		}
	}
	if (cur.trim()) out.push(cur.trim());
	return out;
}

const isSizeToken = (t: string) =>
	isTrackLength(t) ||
	FR_RE.test(t) ||
	TRACK_KEYWORDS.has(t) ||
	CHAR_SHEET_VAR_RE.test(t);

/** `minmax(<size>, <size>)` — no nesting of `minmax` / `repeat` (matches CSS). */
function isMinmax(tok: string): boolean {
	const m = /^minmax\((.*)\)$/is.exec(tok);
	if (!m) return false;
	const args = splitTopLevel(m[1], ",");
	return args.length === 2 && args.every(isSizeToken);
}

/** `fit-content(<length or --char-sheet var>)`. */
function isFitContent(tok: string): boolean {
	const m = /^fit-content\((.*)\)$/is.exec(tok);
	if (!m) return false;
	const arg = m[1].trim();
	return isTrackLength(arg) || CHAR_SHEET_VAR_RE.test(arg);
}

/**
 * One grid track: a size token, a `minmax(...)`, a `fit-content(...)`, or a
 * `repeat(<int 1–50 | auto-fill | auto-fit>, <size|minmax>+)`. `calc()` and
 * nested `repeat()` are intentionally rejected.
 */
function isTrackToken(raw: string): boolean {
	const tok = raw.trim();
	if (isSizeToken(tok) || isMinmax(tok) || isFitContent(tok)) return true;

	const r = /^repeat\((.*)\)$/is.exec(tok);
	if (r) {
		const args = splitTopLevel(r[1], ",");
		if (args.length !== 2 || !REPEAT_COUNT_RE.test(args[0])) return false;
		const tracks = splitTopLevel(args[1], " ");
		return tracks.length > 0 && tracks.every((t) => isSizeToken(t) || isMinmax(t));
	}
	return false;
}

const SIZES: readonly SheetSize[] = ["xs", "sm", "md", "lg", "full"];

/**
 * The class for a `size` token, or `undefined` for an absent or unknown value
 * (DEV-warned), so the element keeps its default width.
 */
export function sizeClass(size: unknown, context: string): string | undefined {
	if (size == null) return undefined;
	if (SIZES.includes(size as SheetSize)) return styles[`size-${size}`];
	if (import.meta.env.DEV) {
		console.warn(
			`[sheet] ${context}: size "${String(size)}" is not one of ${SIZES.join(", ")}`,
		);
	}
	return undefined;
}

/**
 * A `section`'s `width`: one non-negative px / rem / em length (or `0`).
 * `undefined` for an absent or invalid value, so the section takes its default.
 */
export function validateSectionWidth(
	width: unknown,
	context: string,
): string | undefined {
	if (width == null) return undefined;
	const tok = typeof width === "string" ? width.trim() : "";
	if (isNonNegativeLength(tok)) return tok;
	if (import.meta.env.DEV) {
		console.warn(
			`[sheet] ${context}: width "${String(width)}" is not a non-negative px, rem, or em length`,
		);
	}
	return undefined;
}

/** A `section`'s `grow`: a non-negative finite number, else `undefined`. */
export function validateSectionGrow(
	grow: unknown,
	context: string,
): number | undefined {
	if (grow == null) return undefined;
	if (typeof grow === "number" && Number.isFinite(grow) && grow >= 0) return grow;
	if (import.meta.env.DEV) {
		console.warn(
			`[sheet] ${context}: grow "${String(grow)}" is not a non-negative number`,
		);
	}
	return undefined;
}

export type Orient = "horizontal" | "vertical";

/** `orient_children`, falling back to `fallback` for an absent or unknown value. */
export function resolveOrient(
	value: unknown,
	fallback: Orient,
	context: string,
): Orient {
	if (value == null) return fallback;
	if (value === "horizontal" || value === "vertical") return value;
	if (import.meta.env.DEV) {
		console.warn(
			`[sheet] ${context}: orient_children "${String(value)}" is not horizontal or vertical`,
		);
	}
	return fallback;
}

/** Whether one `columns` entry is an allowed track; the same test `validateColumns` applies, without the DEV warning. */
export const isValidColumnTrack = (entry: string): boolean => isTrackToken(entry);

/**
 * `style` plus a validated track list. Inline, and applied after the author's
 * `styles`, so neither those nor a helper class can override the tracks.
 */
export function withColumns(
	style: CSSProperties | undefined,
	gridTemplateColumns: string | undefined,
): CSSProperties | undefined {
	return gridTemplateColumns ? { ...style, gridTemplateColumns } : style;
}

/**
 * Returns `undefined` for an empty or all-invalid list so the element falls back
 * to derived tracks instead of breaking the layout.
 */
export function validateColumns(
	columns: readonly string[] | undefined,
	context: string,
): string | undefined {
	if (columns == null || columns.length === 0) return undefined;
	const good: string[] = [];
	for (const entry of columns) {
		if (isTrackToken(entry)) {
			good.push(entry.trim());
		} else if (import.meta.env.DEV) {
			console.warn(
				`[sheet] ${context}: grid column "${entry}" is not an allowed track size`,
			);
		}
	}
	return good.length > 0 ? good.join(" ") : undefined;
}
