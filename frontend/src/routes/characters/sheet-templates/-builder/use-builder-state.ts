import { useState } from "react";
import { type NodePath, pathKey } from "../-components/node-path";
import type { PaneTab } from "./EditPane";
import { invertChange, type ListChange, shiftKeys, withAncestors } from "./layers";
import type { EditContext } from "./use-builder-history";

// The tab a closed pane reopens on when a block is selected.
const DEFAULT_TAB: PaneTab = "settings";

interface BuilderState {
	selection: NodePath | null;
	/** The grid item whose canvas label was clicked; a new object per click. */
	focusItem: { index: number } | null;
	/** Which add popover is open: at most one, named by where it was opened. */
	openAdd: string | null;
	tab: PaneTab;
	/** A new object asks the Layers tree to take focus. */
	treeFocus: object | null;
	error: string | null;
	/** Tied to the layout it produced, so it can be dropped once that moves on. */
	notice: { message: string; layout: string; heldFor?: string | null } | null;
	/** Open Layers rows, as position-based keys. */
	expanded: ReadonlySet<string>;
}

const inLayersTree = (el: Element | null) => el?.closest("[data-layers-tree]") != null;

// Layers is the only tab that needs no selection, so it alone keeps the pane open.
const withSelection = (
	state: BuilderState,
	selection: NodePath | null,
): BuilderState => ({
	...state,
	selection,
	tab: selection === null && state.tab !== "layers" ? DEFAULT_TAB : state.tab,
});

// What no change of selection or layout should leave behind.
const CLEARED = {
	focusItem: null,
	openAdd: null,
	error: null,
	notice: null,
} satisfies Partial<BuilderState>;

/** The template builder's transient UI state: everything that isn't the layout. */
export function useBuilderState(initialExpanded: () => ReadonlySet<string>) {
	const [state, setState] = useState<BuilderState>(() => ({
		...CLEARED,
		selection: null,
		tab: DEFAULT_TAB,
		treeFocus: null,
		expanded: initialExpanded(),
	}));
	const patch = (changes: Partial<BuilderState>) =>
		setState((current) => ({ ...current, ...changes }));

	const focusTree = () => patch({ treeFocus: {} });

	/** The focused row's key will name a different block once the layout changes. */
	const followTreeFocus = () => {
		if (inLayersTree(document.activeElement)) focusTree();
	};

	const select = (path: NodePath | null, item?: number) => {
		// The canvas swallows mousedown, so focus stays in an inspector field that
		// would otherwise be unmounted without ever committing its edit. The tree
		// selects as focus moves through it, so it has to keep focus.
		const active = document.activeElement;
		// Nor does the problem list have anything to commit.
		if (
			active instanceof HTMLElement &&
			!inLayersTree(active) &&
			!active.closest("[data-builder-problems]")
		) {
			active.blur();
		}
		const key = path && pathKey(path);
		setState((current) => {
			const next = withSelection(current, path);
			// A notice raised by the edit that blur just committed stays. A canvas
			// press selects on both pointerdown and click, so it has to last both.
			const { notice } = current;
			const keep =
				notice !== null && (notice !== state.notice || notice.heldFor === key);
			return {
				...next,
				...CLEARED,
				notice: keep ? { ...notice, heldFor: key } : null,
				// A fresh object each time, so clicking the same label again refocuses it.
				focusItem: item === undefined ? null : { index: item },
				tab: item === undefined ? next.tab : "lists",
				expanded: path ? withAncestors(next.expanded, path) : next.expanded,
			};
		});
	};

	const close = () => {
		select(null);
		patch({ tab: DEFAULT_TAB, treeFocus: null });
	};

	const showTab = (tab: PaneTab) => {
		// A tab is selected before it takes focus, so the field being typed in would
		// be unmounted without committing. Only fields: arrow keys keep tab focus.
		const active = document.activeElement;
		if (
			active instanceof HTMLElement &&
			active.matches("input, textarea, [contenteditable]")
		) {
			active.blur();
		}
		// Returning to Lists would otherwise refocus the item clicked earlier.
		patch({ tab, focusItem: null });
	};

	return {
		...state,
		select,
		close,
		showTab,
		focusTree,
		followTreeFocus,
		treeFocused: () => patch({ treeFocus: null }),
		/** Arrowing through the Layers tree selects blocks, so that tab stays put. */
		showSettings: () =>
			setState((current) => ({
				...current,
				tab: current.tab === "layers" ? current.tab : DEFAULT_TAB,
			})),
		showLayers: () => {
			showTab("layers");
			focusTree();
			setState((current) => ({
				...current,
				expanded: current.selection
					? withAncestors(current.expanded, current.selection)
					: current.expanded,
			}));
		},
		/** Drops a selection that an outside edit (the Code tab) left pointing at nothing. */
		dropSelection: () =>
			setState((current) => ({ ...withSelection(current, null), openAdd: null })),
		/** Follows a builder edit that has just been committed. */
		edited: (selection: NodePath | null, change: ListChange | null) =>
			setState((current) => {
				const shifted = change ? shiftKeys(current.expanded, change) : current.expanded;
				return {
					...withSelection(current, selection),
					...CLEARED,
					expanded: selection ? withAncestors(shifted, selection) : shifted,
				};
			}),
		/** Follows an undo or redo of the edit described by `context`. */
		restore: (context: EditContext, direction: "undo" | "redo") =>
			setState((current) => {
				const undoing = direction === "undo";
				const change =
					context.change && undoing ? invertChange(context.change) : context.change;
				const shifted = new Set(
					change ? shiftKeys(current.expanded, change) : current.expanded,
				);
				if (undoing) for (const key of context.reopen) shifted.add(key);
				const target = undoing ? context.before : context.after;
				const selection = current.selection === null ? null : target;
				return {
					...withSelection(current, selection),
					...CLEARED,
					expanded: selection ? withAncestors(shifted, selection) : shifted,
				};
			}),
		setOpenAdd: (openAdd: string | null) => patch({ openAdd }),
		setExpanded: (expanded: ReadonlySet<string>) => patch({ expanded }),
		fail: (error: string) => patch({ error }),
		dismissError: () => patch({ error: null }),
		showNotice: (message: string, layout: string) =>
			patch({ notice: { message, layout } }),
		dismissNotice: () => patch({ notice: null }),
	};
}
