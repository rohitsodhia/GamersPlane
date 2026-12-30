import {
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { GRID_ITEM_ATTR, SHEET_NODE_ATTR } from "./design-node";
import { type NodePath, type PathSegment, pathKey } from "./node-path";

const FOCUSABLE =
	'a[href], button, input, select, textarea, summary, [contenteditable="true"], [tabindex]';

const MARK_OUTLINES = {
	error: "2px dashed var(--gp-red-text)",
	warning: "2px dotted var(--gp-warning-text)",
};

/** Inverse of `pathKey`: slot names are identifiers, so a numeric segment is an index. */
export function parsePathKey(key: string): NodePath {
	return key.split(".").map((s): PathSegment => (/^\d+$/.test(s) ? Number(s) : s));
}

/** `[data-sheet-node="…"]` with the value escaped for a quoted attribute selector. */
export function nodeSelector(key: string): string {
	const escaped = key.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\a ");
	return `[${SHEET_NODE_ATTR}="${escaped}"]`;
}

// A template grid's label cells repeat the grid's own key, so only the outermost
// match is the node.
function outlineSelector(key: string): string {
	const node = nodeSelector(key);
	return `${node}:not(${node} *)`;
}

function nodeKeyAt(target: EventTarget | null): string | null {
	if (!(target instanceof Element)) return null;
	return target.closest(`[${SHEET_NODE_ATTR}]`)?.getAttribute(SHEET_NODE_ATTR) ?? null;
}

/**
 * The `items` index of the template grid row whose generated label cell `target`
 * is in. A template grid row has no node of its own, so a hit anywhere in it
 * resolves to the grid (or to a template cell); only the former is a label click.
 */
function gridItemAt(target: EventTarget | null, key: string): number | null {
	if (!(target instanceof Element)) return null;
	const row = target.closest(`[${GRID_ITEM_ATTR}]`);
	if (row?.parentElement?.getAttribute(SHEET_NODE_ATTR) !== key) return null;
	const index = Number(row.getAttribute(GRID_ITEM_ATTR));
	return Number.isInteger(index) ? index : null;
}

/**
 * Wraps a `<SheetRenderer design>` so a click selects a node instead of using
 * it. Interaction is blocked by capture-phase handlers rather than `inert`:
 * browsers skip inert subtrees when hit-testing, so a click on a field would
 * retarget to this wrapper and no longer say which node was hit (jsdom doesn't
 * model that, so a test would not catch it). Keyboard focus is removed by
 * stamping `tabindex="-1"` on every control, including ones that appear later.
 *
 * Hover state lives here and `children` keeps its identity, so moving the
 * pointer re-renders only the generated outline rules, not the sheet.
 */
export function DesignCanvas({
	selected,
	marks,
	onSelect,
	children,
}: {
	selected: NodePath | null;
	/** Nodes to outline as faulty, by `pathKey`. */
	marks?: ReadonlyMap<string, "error" | "warning">;
	/** `item`: set when the press was on a template grid row's generated label. */
	onSelect: (path: NodePath, item?: number) => void;
	children: ReactNode;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const [hovered, setHovered] = useState<string | null>(null);

	useEffect(() => {
		const root = ref.current;
		if (root == null) return;
		const stamp = () => {
			for (const el of root.querySelectorAll(FOCUSABLE)) {
				if (el.getAttribute("tabindex") !== "-1") el.setAttribute("tabindex", "-1");
			}
		};
		stamp();
		const observer = new MutationObserver(stamp);
		observer.observe(root, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["tabindex"],
		});
		return () => observer.disconnect();
	}, []);

	const swallow = (e: PointerEvent | MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
	};

	const select = (e: PointerEvent | MouseEvent) => {
		const key = nodeKeyAt(e.target);
		if (key == null) return;
		swallow(e);
		if (e.button !== 0) return;
		const item = gridItemAt(e.target, key);
		if (item == null) onSelect(parsePathKey(key));
		else onSelect(parsePathKey(key), item);
	};

	const selectedKey = selected == null ? null : pathKey(selected);
	const rules: string[] = [];
	// The hover and selection rules follow, so that they win on a marked node.
	for (const [key, level] of marks ?? []) {
		rules.push(
			`${outlineSelector(key)} { outline: ${MARK_OUTLINES[level]} !important; outline-offset: 3px !important; }`,
		);
	}
	if (hovered != null && hovered !== selectedKey) {
		rules.push(
			`${outlineSelector(hovered)} { outline: 1px dashed var(--gp-light-blue) !important; outline-offset: 3px !important; }`,
		);
	}
	if (selectedKey != null) {
		rules.push(
			`${outlineSelector(selectedKey)} { outline: 2px solid var(--gp-light-blue) !important; outline-offset: 3px !important; }`,
		);
	}

	return (
		<div
			ref={ref}
			onPointerDownCapture={select}
			onMouseDownCapture={swallow}
			onClickCapture={select}
			onPointerOver={(e) => setHovered(nodeKeyAt(e.target))}
			onPointerLeave={() => setHovered(null)}
		>
			<style>{rules.join("\n")}</style>
			{children}
		</div>
	);
}
