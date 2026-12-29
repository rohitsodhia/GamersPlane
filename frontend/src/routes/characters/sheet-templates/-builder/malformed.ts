import { ROOT_SLOT } from "../-components/node-path";
import { CHILD_KEYS } from "./paths";

export interface Malformed {
	/** Written as the API writes it, such as `elements[0].content[2]`. */
	path: string;
	expected: "object" | "list";
}

// The builder and renderer read these types' `content` without checking it's there.
const NEEDS_CONTENT = new Set<unknown>(["grid_row", "grid_header", "repeater", "loop"]);

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

function inList(list: readonly unknown[], path: string): Malformed | null {
	for (const [index, node] of list.entries()) {
		const found = inNode(node, `${path}[${index}]`);
		if (found) return found;
	}
	return null;
}

function inNode(node: unknown, path: string): Malformed | null {
	if (!isObject(node)) return { path, expected: "object" };
	for (const key of CHILD_KEYS) {
		const needed = key === "content" && NEEDS_CONTENT.has(node["type"]);
		if (!(key in node) && !needed) continue;
		const children = node[key];
		if (!Array.isArray(children)) {
			return { path: `${path}.${key}`, expected: "list" };
		}
		const found = inList(children, `${path}.${key}`);
		if (found) return found;
	}
	// A loop's `items` are free-form data, so only a template grid's are checked.
	if (node["type"] === "template_grid" && "items" in node) {
		const items = node["items"];
		if (!Array.isArray(items)) return { path: `${path}.items`, expected: "list" };
		const index = items.findIndex((item) => !isObject(item));
		if (index >= 0) return { path: `${path}.items[${index}]`, expected: "object" };
	}
	return null;
}

/**
 * The first spot in a layout's element tree that is shaped in a way the builder
 * can't walk, or `null`. A missing or non-list `elements` is left to the builder.
 */
export function findMalformed(layout: unknown): Malformed | null {
	const elements = isObject(layout) ? layout[ROOT_SLOT] : undefined;
	return Array.isArray(elements) ? inList(elements, ROOT_SLOT) : null;
}
