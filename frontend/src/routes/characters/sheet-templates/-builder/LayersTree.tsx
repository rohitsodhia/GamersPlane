import clsx from "clsx";
import { type KeyboardEvent, useEffect, useRef } from "react";
import {
	Button,
	Collection,
	type Key,
	Tree,
	TreeItem,
	TreeItemContent,
} from "react-aria-components";
import { parsePathKey } from "../-components/design-canvas";
import styles from "./builder.module.css";
import { allRows, type LayerRow } from "./layers";
import type { NodePath } from "./paths";

const rowElement = (tree: Element, key: Key) =>
	tree.querySelector<HTMLElement>(`[data-key="${key}"]`);

// `scrollIntoView` would scroll the page behind the pane as well as the tree.
function reveal(tree: Element, row: Element) {
	const box = tree.getBoundingClientRect();
	const rect = row.getBoundingClientRect();
	if (rect.top < box.top) tree.scrollTop -= box.top - rect.top;
	else if (rect.bottom > box.bottom) tree.scrollTop += rect.bottom - box.bottom;
}

function renderRow(row: LayerRow) {
	return (
		<TreeItem
			id={row.key}
			textValue={row.required ? `${row.label}, required` : row.label}
			className={clsx(styles["layer-row"], row.kind === "slot" && styles["layer-slot"])}
		>
			<TreeItemContent>
				{({ hasChildItems }) => (
					<>
						{hasChildItems ? (
							<Button slot="chevron" className={styles["layer-chevron"]}>
								<span aria-hidden="true">›</span>
							</Button>
						) : (
							<span className={styles["layer-chevron"]} />
						)}
						<span className={styles["layer-label"]} title={row.label}>
							{row.label}
						</span>
						{row.required ? (
							<span className={styles["required-badge"]}>Required</span>
						) : null}
					</>
				)}
			</TreeItemContent>
			<Collection items={row.children}>{renderRow}</Collection>
		</TreeItem>
	);
}

export function LayersTree({
	rows,
	selectedKey,
	expandedKeys,
	onExpandedChange,
	onSelect,
	onDeselect,
	onMove,
	focusRequest,
	onFocused,
}: {
	rows: LayerRow[];
	selectedKey: string | null;
	expandedKeys: ReadonlySet<string>;
	onExpandedChange: (keys: Set<string>) => void;
	onSelect: (path: NodePath) => void;
	onDeselect: () => void;
	onMove: (delta: -1 | 1) => void;
	/** A new object asks for focus on the selected row. */
	focusRequest: object | null;
	onFocused: () => void;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const focusedKey = useRef<Key | null>(null);

	useEffect(() => {
		if (selectedKey === null) return;
		// The tree builds its rows in a second pass, after this effect.
		const frame = requestAnimationFrame(() => {
			const tree = ref.current;
			const row = tree && rowElement(tree, selectedKey);
			if (tree && row) reveal(tree, row);
		});
		return () => cancelAnimationFrame(frame);
	}, [selectedKey]);

	useEffect(() => {
		if (!focusRequest) return;
		const frame = requestAnimationFrame(() => {
			const tree = ref.current;
			if (!tree) return;
			const row =
				(selectedKey !== null ? rowElement(tree, selectedKey) : null) ??
				(focusedKey.current !== null ? rowElement(tree, focusedKey.current) : null) ??
				tree.querySelector<HTMLElement>("[data-key]");
			(row ?? tree).focus({ preventScroll: true });
			if (row) reveal(tree, row);
			onFocused();
		});
		return () => cancelAnimationFrame(frame);
	}, [focusRequest, selectedKey, onFocused]);

	// React Aria takes the arrow keys even with Alt held, and doesn't let Esc out
	// of the tree, so catch these on the way in.
	const onKeyDownCapture = (e: KeyboardEvent) => {
		if (e.ctrlKey || e.metaKey) return;
		let action: (() => void) | null = null;
		if (e.key === "Escape" && !e.altKey) action = onDeselect;
		else if (e.altKey && e.key === "ArrowUp") action = () => onMove(-1);
		else if (e.altKey && e.key === "ArrowDown") action = () => onMove(1);
		if (!action) return;
		e.preventDefault();
		e.stopPropagation();
		action();
	};

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: only intercepts keys from the tree inside
		<div
			className={styles["layers"]}
			data-layers-tree
			onKeyDownCapture={onKeyDownCapture}
			onFocus={(e) => {
				const key = e.target.getAttribute("data-key");
				if (key !== null) focusedKey.current = key;
			}}
		>
			<Tree
				ref={ref}
				aria-label="Layers"
				className={styles["layer-tree"]}
				items={rows}
				selectionMode="single"
				selectionBehavior="replace"
				disallowEmptySelection
				selectedKeys={selectedKey === null ? [] : [selectedKey]}
				onSelectionChange={(keys) => {
					if (keys === "all") return;
					const [key] = keys;
					if (key !== undefined) onSelect(parsePathKey(String(key)));
				}}
				disabledKeys={allRows(rows)
					.filter((row) => !row.selectable)
					.map((row) => row.key)}
				disabledBehavior="selection"
				expandedKeys={expandedKeys}
				onExpandedChange={(keys) => onExpandedChange(new Set([...keys].map(String)))}
				renderEmptyState={() => <p className={styles["field-note"]}>No blocks yet.</p>}
			>
				{renderRow}
			</Tree>
		</div>
	);
}
