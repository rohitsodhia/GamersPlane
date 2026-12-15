import { type ReactNode, type RefObject, useLayoutEffect, useState } from "react";
import { nodeSelector } from "../-components/design-canvas";
import styles from "./builder.module.css";

interface Anchor {
	left: number;
	bottom: number;
	width: number;
}

/**
 * Where the selected node's bottom-left corner sits inside `wrapRef`, and how
 * wide it is. The markup of the sheet's components stays untouched, so this
 * reads the node's rect and re-reads it whenever the sheet could have
 * reflowed.
 */
function useNodeAnchor(wrapRef: RefObject<HTMLElement | null>, nodeKey: string) {
	const [anchor, setAnchor] = useState<Anchor | null>(null);

	// A reflow can come from any render (an edit changes the text) or from the
	// viewport, so measure after every commit; the equality check ends the loop.
	useLayoutEffect(() => {
		const measure = () => {
			const wrap = wrapRef.current;
			const node = wrap?.querySelector(nodeSelector(nodeKey));
			if (!wrap || !node) return setAnchor(null);
			const wrapRect = wrap.getBoundingClientRect();
			const rect = node.getBoundingClientRect();
			const next = {
				left: rect.left - wrapRect.left,
				bottom: rect.bottom - wrapRect.top,
				width: rect.width,
			};
			setAnchor((current) =>
				current &&
				current.left === next.left &&
				current.bottom === next.bottom &&
				current.width === next.width
					? current
					: next,
			);
		};
		measure();
		const observer = new ResizeObserver(measure);
		if (wrapRef.current) observer.observe(wrapRef.current);
		const node = wrapRef.current?.querySelector(nodeSelector(nodeKey));
		if (node) observer.observe(node);
		return () => observer.disconnect();
	});

	return anchor;
}

/**
 * Add buttons hanging off the selected node's bottom edge: `start` under the
 * bottom-left corner, `end` under the bottom-right one.
 */
export function SelectionHandles({
	wrapRef,
	nodeKey,
	start,
	end,
}: {
	wrapRef: RefObject<HTMLElement | null>;
	nodeKey: string;
	start: ReactNode;
	end?: ReactNode;
}) {
	const anchor = useNodeAnchor(wrapRef, nodeKey);
	if (!anchor) return null;
	return (
		<div
			className={styles["handles"]}
			role="toolbar"
			aria-label="Add around selected block"
			style={{
				left: `${anchor.left}px`,
				top: `${anchor.bottom}px`,
				width: `${anchor.width}px`,
			}}
		>
			<div className={styles["handles-group"]}>{start}</div>
			{end ? <div className={styles["handles-end"]}>{end}</div> : null}
		</div>
	);
}
