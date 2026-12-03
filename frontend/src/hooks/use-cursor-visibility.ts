import type { Editor } from "@tiptap/react";
import { type RefObject, useEffect } from "react";

const CARET_MARGIN = 8;

/**
 * Keeps the caret above the toolbar that is docked over the on-screen keyboard,
 * scrolling the window when it would end up underneath.
 */
export function useCursorVisibility({
	editor,
	toolbarRef,
	enabled,
}: {
	editor: Editor | null;
	toolbarRef: RefObject<HTMLElement | null>;
	enabled: boolean;
}) {
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!enabled || !editor || !viewport) return;

		let frame = 0;
		const ensureVisible = () => {
			frame = 0;
			if (!editor.view.hasFocus()) return;

			const caret = editor.view.coordsAtPos(editor.state.selection.head);
			const toolbarHeight = toolbarRef.current?.getBoundingClientRect().height ?? 0;
			const limit = viewport.offsetTop + viewport.height - toolbarHeight - CARET_MARGIN;
			if (caret.bottom > limit) {
				window.scrollBy({ top: caret.bottom - limit });
			}
		};
		const schedule = () => {
			if (!frame) frame = requestAnimationFrame(ensureVisible);
		};

		schedule();
		editor.on("selectionUpdate", schedule);
		viewport.addEventListener("resize", schedule);
		return () => {
			editor.off("selectionUpdate", schedule);
			viewport.removeEventListener("resize", schedule);
			if (frame) cancelAnimationFrame(frame);
		};
	}, [editor, toolbarRef, enabled]);
}
