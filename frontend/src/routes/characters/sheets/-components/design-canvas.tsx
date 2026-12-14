import {
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { type NodePath, type PathSegment, pathKey } from "../-builder/paths";
import { SHEET_NODE_ATTR } from "./design-node";

const FOCUSABLE =
	'a[href], button, input, select, textarea, summary, [contenteditable="true"], [tabindex]';

/** Inverse of `pathKey`: slot names are identifiers, so a numeric segment is an index. */
export function parsePathKey(key: string): NodePath {
	return key.split(".").map((s): PathSegment => (/^\d+$/.test(s) ? Number(s) : s));
}

/** `[data-sheet-node="…"]` with the value escaped for a quoted attribute selector. */
export function nodeSelector(key: string): string {
	const escaped = key.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\a ");
	return `[${SHEET_NODE_ATTR}="${escaped}"]`;
}

function nodeKeyAt(target: EventTarget | null): string | null {
	if (!(target instanceof Element)) return null;
	return target.closest(`[${SHEET_NODE_ATTR}]`)?.getAttribute(SHEET_NODE_ATTR) ?? null;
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
	onSelect,
	children,
}: {
	selected: NodePath | null;
	onSelect: (path: NodePath) => void;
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
		if (e.button === 0) onSelect(parsePathKey(key));
	};

	const selectedKey = selected == null ? null : pathKey(selected);
	const rules: string[] = [];
	if (hovered != null && hovered !== selectedKey) {
		rules.push(
			`${nodeSelector(hovered)} { outline: 1px dashed var(--gp-light-blue); outline-offset: -1px; }`,
		);
	}
	if (selectedKey != null) {
		rules.push(
			`${nodeSelector(selectedKey)} { outline: 2px solid var(--gp-light-blue); outline-offset: -2px; }`,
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
