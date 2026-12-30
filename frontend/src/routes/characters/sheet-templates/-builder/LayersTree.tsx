import clsx from "clsx";
import { type KeyboardEvent, useEffect, useRef } from "react";
import {
	Button,
	Collection,
	DropIndicator,
	type Key,
	Tree,
	TreeItem,
	TreeItemContent,
	useDragAndDrop,
} from "react-aria-components";
import { parsePathKey } from "../-components/design-canvas";
import type { NodePath } from "../-components/node-path";
import styles from "./builder.module.css";
import { allRows, type DropPosition, type LayerRow, type RowProblems } from "./layers";
import { ProblemIcon } from "./ProblemIcon";
import { countText, insideText, worstLevel } from "./problem-text";

const rowElement = (tree: Element, key: Key) =>
	tree.querySelector<HTMLElement>(`[data-key="${key}"]`);

// `scrollIntoView` would scroll the page behind the pane as well as the tree.
function reveal(tree: Element, row: Element) {
	const box = tree.getBoundingClientRect();
	const rect = row.getBoundingClientRect();
	if (rect.top < box.top) tree.scrollTop -= box.top - rect.top;
	else if (rect.bottom > box.bottom) tree.scrollTop += rect.bottom - box.bottom;
}

export function LayersTree({
	rows,
	problems,
	selectedKey,
	expandedKeys,
	onExpandedChange,
	onSelect,
	onDeselect,
	onMove,
	canDrop,
	onDrop,
	focusRequest,
	onFocused,
}: {
	rows: LayerRow[];
	problems: ReadonlyMap<string, RowProblems>;
	selectedKey: string | null;
	expandedKeys: ReadonlySet<string>;
	onExpandedChange: (keys: Set<string>) => void;
	onSelect: (path: NodePath) => void;
	onDeselect: () => void;
	onMove: (delta: -1 | 1) => void;
	canDrop: (from: NodePath, row: LayerRow, position: DropPosition) => boolean;
	onDrop: (from: NodePath, row: LayerRow, position: DropPosition) => void;
	/** A new object asks for focus on the selected row. */
	focusRequest: object | null;
	onFocused: () => void;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const focusedKey = useRef<Key | null>(null);
	// `getDropOperation` isn't told what is being dragged.
	const dragged = useRef<NodePath | null>(null);
	const flatRows = allRows(rows);
	// Looked up for every row on each step of a drag.
	const rowsByKey = new Map<Key, LayerRow>(flatRows.map((row) => [row.key, row]));

	const { dragAndDropHooks } = useDragAndDrop({
		// Only the handle drags, so a press or a swipe on a row still selects or scrolls.
		pointerDragSource: "handle",
		getItems: (keys) => [...keys].map((key) => ({ "text/plain": String(key) })),
		onDragStart: (e) => {
			const [key] = e.keys;
			dragged.current = parsePathKey(String(key));
		},
		onDragEnd: () => {
			dragged.current = null;
		},
		getDropOperation: (target) => {
			if (target.type !== "item" || !dragged.current) return "cancel";
			const row = rowsByKey.get(target.key);
			return row && canDrop(dragged.current, row, target.dropPosition)
				? "move"
				: "cancel";
		},
		onMove: (e) => {
			const [key] = e.keys;
			const row = rowsByKey.get(e.target.key);
			if (row) onDrop(parsePathKey(String(key)), row, e.target.dropPosition);
		},
		renderDropIndicator: (target) => (
			<DropIndicator target={target} className={styles["layer-drop"]} />
		),
	});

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
	// of the tree, so catch these on the way in. During a drag they are the drag's:
	// the app mounts React on `document`, so this runs before its listener there.
	const onKeyDownCapture = (e: KeyboardEvent) => {
		if (dragged.current) return;
		const mod = e.ctrlKey || e.metaKey;
		// Focusing such a row leaves the previous block selected, so the shortcuts
		// that edit the selection would hit a block the user isn't on.
		const rowKey = (e.target as Element)
			.closest("[data-key]")
			?.getAttribute("data-key");
		const editsSelection =
			e.key === "Delete" ||
			e.key === "Backspace" ||
			(mod && e.key.toLowerCase() === "d") ||
			(e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown"));
		if (editsSelection && rowKey && rowsByKey.get(rowKey)?.selectable === false) {
			e.preventDefault();
			e.stopPropagation();
			return;
		}
		if (mod) return;
		let action: (() => void) | null = null;
		if (e.key === "Escape" && !e.altKey) action = onDeselect;
		else if (e.altKey && e.key === "ArrowUp") action = () => onMove(-1);
		else if (e.altKey && e.key === "ArrowDown") action = () => onMove(1);
		if (!action) return;
		e.preventDefault();
		e.stopPropagation();
		action();
	};

	// The tree caches rows by their objects, so anything else they show goes here.
	const rowDependencies = [problems, expandedKeys];
	const renderRow = (row: LayerRow) => {
		// Slot rows and unknown types stay put. They keep a hidden handle because
		// the tree expects one on every row.
		const draggable = row.selectable;
		const own = problems.get(row.key)?.own ?? [];
		const hidden = expandedKeys.has(row.key)
			? []
			: (problems.get(row.key)?.inside ?? []);
		const textValue = [
			row.label,
			row.required ? "required" : "",
			countText(own),
			hidden.length > 0 ? insideText(hidden) : "",
		]
			.filter(Boolean)
			.join(", ");
		return (
			<TreeItem
				id={row.key}
				textValue={textValue}
				className={clsx(
					styles["layer-row"],
					row.kind === "slot" && styles["layer-slot"],
				)}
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
							{own.length > 0 ? (
								<span className={styles["layer-problem"]} title={countText(own)}>
									<ProblemIcon level={worstLevel(own)} />
								</span>
							) : null}
							{hidden.length > 0 ? (
								<span
									className={styles["layer-problem-count"]}
									data-level={worstLevel(hidden)}
									title={insideText(hidden)}
								>
									<ProblemIcon level={worstLevel(hidden)} />
									{hidden.length}
								</span>
							) : null}
							{row.required ? (
								<span className={styles["required-badge"]}>Required</span>
							) : null}
							<Button
								slot="drag"
								className={clsx(
									styles["layer-drag"],
									!draggable && styles["layer-drag-none"],
								)}
								isDisabled={!draggable}
							>
								<span aria-hidden="true">⠿</span>
							</Button>
						</>
					)}
				</TreeItemContent>
				<Collection items={row.children} dependencies={rowDependencies}>
					{renderRow}
				</Collection>
			</TreeItem>
		);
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
				dependencies={rowDependencies}
				dragAndDropHooks={dragAndDropHooks}
				selectionMode="single"
				selectionBehavior="replace"
				disallowEmptySelection
				selectedKeys={selectedKey === null ? [] : [selectedKey]}
				onSelectionChange={(keys) => {
					if (keys === "all") return;
					const [key] = keys;
					if (key !== undefined) onSelect(parsePathKey(String(key)));
				}}
				disabledKeys={flatRows.filter((row) => !row.selectable).map((row) => row.key)}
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
