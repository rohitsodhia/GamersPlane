import { type RefObject, useEffect } from "react";

export const KEYBOARD_INSET_VAR = "--editor-keyboard-inset";

/**
 * How much of the layout viewport the on-screen keyboard (or any other browser UI)
 * covers at the bottom. A `position: fixed` element anchors to the layout viewport,
 * which mobile browsers don't shrink for the keyboard.
 */
export function getKeyboardInset(viewport: VisualViewport): number {
	return Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
}

/**
 * Publishes the keyboard inset as a CSS variable on `target` while `enabled`.
 * It writes the style directly, once per frame, so the toolbar tracks the keyboard
 * without a React render (or a throttle) in between.
 */
export function useKeyboardInset(
	target: RefObject<HTMLElement | null>,
	enabled: boolean,
) {
	useEffect(() => {
		const element = target.current;
		const viewport = window.visualViewport;
		if (!enabled || !element || !viewport) return;

		let frame = 0;
		const update = () => {
			frame = 0;
			element.style.setProperty(KEYBOARD_INSET_VAR, `${getKeyboardInset(viewport)}px`);
		};
		const schedule = () => {
			if (!frame) frame = requestAnimationFrame(update);
		};

		update();
		viewport.addEventListener("resize", schedule);
		viewport.addEventListener("scroll", schedule);
		return () => {
			viewport.removeEventListener("resize", schedule);
			viewport.removeEventListener("scroll", schedule);
			if (frame) cancelAnimationFrame(frame);
			element.style.removeProperty(KEYBOARD_INSET_VAR);
		};
	}, [target, enabled]);
}
