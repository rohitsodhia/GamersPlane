import { useEffect } from "react";

export interface ShortcutActions {
	onUndo: () => void;
	onRedo: () => void;
	onMove: (delta: -1 | 1) => void;
	onDuplicate: () => void;
	onDelete: () => void;
	onClose: () => void;
}

// A shortcut must never swallow typing, a native undo, or a menu's own keys. The
// edit pane's form counts whole: its Select and checkbox use the same keys.
const TYPING_TARGET =
	'input, textarea, select, form, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="menu"], [role="listbox"], [role="dialog"]';

export function useBuilderShortcuts(
	actions: ShortcutActions,
	state: {
		canEditBlock: boolean;
		paneOpen: boolean;
		canUndo: boolean;
		canRedo: boolean;
		isLocked: boolean;
	},
) {
	// Re-attached every render so the handler always sees the latest actions.
	useEffect(() => {
		if (state.isLocked) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.defaultPrevented) return;
			if (e.target instanceof Element && e.target.closest(TYPING_TARGET)) return;
			const mod = e.ctrlKey || e.metaKey;
			const key = e.key.toLowerCase();
			const run = (enabled: boolean, action: () => void) => {
				if (!enabled) return;
				e.preventDefault();
				action();
			};

			if (mod && !e.altKey && key === "z") {
				run(
					e.shiftKey ? state.canRedo : state.canUndo,
					e.shiftKey ? actions.onRedo : actions.onUndo,
				);
			} else if (mod && !e.altKey && !e.shiftKey && key === "d") {
				run(state.canEditBlock, actions.onDuplicate);
			} else if (e.altKey && !mod && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
				run(state.canEditBlock, () => actions.onMove(e.key === "ArrowUp" ? -1 : 1));
			} else if (!mod && !e.altKey && (e.key === "Delete" || e.key === "Backspace")) {
				run(state.canEditBlock, actions.onDelete);
			} else if (e.key === "Escape" && !mod && !e.altKey) {
				run(state.paneOpen, actions.onClose);
			}
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	});
}
