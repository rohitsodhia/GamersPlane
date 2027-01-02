// Which repeater row shows its controls, and how. Page-wide, so only one row is
// ever picked. A row takes part by carrying `ROW_ATTR`; the nearest such
// ancestor of an event's target wins, which picks the innermost of nested
// repeaters.
//
// With a mouse or a keyboard the picked row shows its strip. After a tap it
// shows a ⋮ button instead, which opens the strip.

import { flushSync } from "react-dom";

export const ROW_ATTR = "data-sheet-row";

/**
 * With a mouse or keyboard a row is `shown` or `idle` (unseen, but still in the
 * tab order). After a tap it is `open` (strip), `menu` (⋮ only), or `closed`.
 */
export type RowState = "idle" | "shown" | "closed" | "menu" | "open";

/** Holds the strip on a row just moved, until the pointer next moves. */
let pinned: Element | null = null;
/** Under the mouse, or last tapped. */
let hovered: Element | null = null;
let focused: Element | null = null;
/** The row whose ⋮ is open. */
let opened: Element | null = null;
let byTouch = false;
let lastInput = "mouse";
let pointerAt = "";

const current = () => {
	const open = byTouch && opened?.isConnected ? opened : null;
	const active =
		open ?? [pinned, hovered, focused].find((row) => row?.isConnected) ?? null;
	return { byTouch, open, active };
};

// A tap's mouse events and click are hit-tested after `pointerup`, so controls
// appearing mid-tap take them from whatever was tapped. What shows is held until
// the click has landed.
let held: {
	view: ReturnType<typeof current>;
	timer?: ReturnType<typeof setTimeout>;
} | null = null;

const listeners = new Set<() => void>();
const emit = () => {
	for (const listener of listeners) listener();
};

const release = () => {
	if (!held) return;
	clearTimeout(held.timer);
	held = null;
	emit();
};

const rowOf = (target: EventTarget | null): Element | null =>
	target instanceof Element ? target.closest(`[${ROW_ATTR}]`) : null;

const toDirect = () => {
	byTouch = false;
	opened = null;
};

const handlers = {
	pointerover(e: PointerEvent) {
		// A move reorders the page under a still pointer, which fires this too.
		if (e.pointerType !== "mouse" || pinned) return;
		toDirect();
		hovered = rowOf(e.target);
		emit();
	},
	pointermove(e: PointerEvent) {
		const at = `${e.clientX},${e.clientY}`;
		if (e.pointerType !== "mouse" || at === pointerAt) return;
		pointerAt = at;
		const row = rowOf(e.target);
		if (!byTouch && !pinned && row === hovered) return;
		toDirect();
		pinned = null;
		hovered = row;
		emit();
	},
	pointerout(e: PointerEvent) {
		if (e.pointerType !== "mouse" || pinned || e.relatedTarget) return;
		hovered = null;
		emit();
	},
	pointerdown(e: PointerEvent) {
		lastInput = e.pointerType;
		pointerAt = `${e.clientX},${e.clientY}`;
		release();
		if (e.pointerType !== "mouse") {
			held = { view: current() };
		} else if (byTouch) {
			toDirect();
			emit();
		}
	},
	// `pointerup` because a touch that turns into a scroll never gets one.
	pointerup(e: PointerEvent) {
		if (e.pointerType === "mouse") return;
		byTouch = true;
		pinned = null;
		hovered = rowOf(e.target);
		// iOS leaves a field focused when the tap lands on nothing focusable.
		if (focused !== hovered) focused = null;
		const onControls = (e.target as Element).closest(
			"[data-row-controls], [data-row-menu]",
		);
		if (!onControls) opened = null;
		// iOS may send no click for a tap on nothing clickable.
		if (held) held.timer = setTimeout(release, 400);
	},
	pointercancel: release,
	click: release,
	keydown(e: KeyboardEvent) {
		lastInput = "keyboard";
		// Not any key: typing on a phone's keyboard sends these too.
		if (e.key === "Tab" && byTouch) {
			toDirect();
			// The strip must be focusable before the browser moves focus.
			flushSync(emit);
		} else if (e.key === "Escape" && opened) {
			const button = opened.querySelector<HTMLElement>(":scope > [data-row-menu]");
			opened = null;
			emit();
			button?.focus();
		}
	},
	focusin(e: FocusEvent) {
		focused = rowOf(e.target);
		// A resting mouse mustn't keep the strip away from where the keyboard is.
		if (lastInput !== "mouse") hovered = null;
		if (pinned !== focused) pinned = null;
		emit();
	},
	focusout(e: FocusEvent) {
		if (e.relatedTarget) return;
		focused = null;
		emit();
	},
};

const toggleListeners = (method: "addEventListener" | "removeEventListener") => {
	for (const [type, handler] of Object.entries(handlers)) {
		document[method](type, handler as EventListener, true);
	}
};

export function subscribeActiveRow(listener: () => void): () => void {
	if (listeners.size === 0) toggleListeners("addEventListener");
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
		if (listeners.size > 0) return;
		toggleListeners("removeEventListener");
		release();
		pinned = hovered = focused = null;
		toDirect();
		lastInput = "mouse";
		pointerAt = "";
	};
}

export function rowState(row: Element | null): RowState {
	const view = held?.view ?? current();
	const active = row !== null && view.active === row;
	if (!view.byTouch) return active ? "shown" : "idle";
	if (row !== null && view.open === row) return "open";
	return active ? "menu" : "closed";
}

export function pinRow(row: Element) {
	pinned = row;
	emit();
}

export function toggleRowMenu(row: Element) {
	opened = opened === row ? null : row;
	emit();
}
