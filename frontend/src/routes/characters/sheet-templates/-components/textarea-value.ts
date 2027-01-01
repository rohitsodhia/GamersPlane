// A text box switched between plain and rich keeps its id, so a character can
// still hold the other kind of value. These read it as the box's own kind.

import type { JSONContent } from "@tiptap/core";

const isDoc = (value: unknown): value is JSONContent =>
	typeof value === "object" &&
	value !== null &&
	(value as { type?: unknown }).type === "doc";

export function richTextValue(value: unknown): JSONContent | undefined {
	if (isDoc(value)) return value;
	if (typeof value !== "string") return undefined;
	return {
		type: "doc",
		content: value.split(/\r\n|\r|\n/).map((line) => ({
			type: "paragraph",
			content: line === "" ? [] : [{ type: "text", text: line }],
		})),
	};
}

const INLINE_TYPES = new Set(["text", "hardBreak", "mention"]);
const TEXT_BLOCK_TYPES = new Set(["paragraph", "heading", "codeBlock"]);

const childrenOf = (node: JSONContent): JSONContent[] =>
	Array.isArray(node.content) ? node.content.filter(Boolean) : [];

function inlineText(node: JSONContent): string {
	if (node.type === "hardBreak") return "\n";
	if (node.type === "mention") return `@${node.attrs?.label ?? node.attrs?.id ?? ""}`;
	return node.text ?? "";
}

function lines(node: JSONContent): string[] {
	const children = childrenOf(node);
	const isTextBlock =
		TEXT_BLOCK_TYPES.has(node.type ?? "") ||
		children.some((child) => INLINE_TYPES.has(child.type ?? ""));
	return isTextBlock ? [children.map(inlineText).join("")] : children.flatMap(lines);
}

const BLANK_TYPES = new Set([
	...TEXT_BLOCK_TYPES,
	"doc",
	"text",
	"hardBreak",
	"bulletList",
	"orderedList",
	"listItem",
	"blockquote",
]);

/** No text and nothing else to look at (an image, a rule, a table, and so on). */
export function isBlankRichText(node: JSONContent | undefined): boolean {
	if (node == null) return true;
	return (
		BLANK_TYPES.has(node.type ?? "") &&
		(node.text ?? "").trim() === "" &&
		childrenOf(node).every(isBlankRichText)
	);
}

export function plainTextValue(value: unknown): string | undefined {
	if (typeof value === "string") return value;
	if (typeof value === "number") return String(value);
	return isDoc(value) ? lines(value).join("\n") : undefined;
}
