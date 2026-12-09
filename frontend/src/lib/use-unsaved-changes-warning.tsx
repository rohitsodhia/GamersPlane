import { useBlocker } from "@tanstack/react-router";
import { useRef } from "react";
import { UnsavedChangesModal } from "#/components/UnsavedChangesModal";

// Warns before the page is left while `isDirty`: a modal for in-app navigation,
// the browser's own prompt for closing or reloading the tab. Render `modal`
// somewhere in the component. Call `allowLeave()` right before navigating away
// after a successful save; the form is still dirty then, and a state update
// would land too late for the navigation that follows it.
export function useUnsavedChangesWarning(isDirty: boolean) {
	const leaving = useRef(false);

	const blocker = useBlocker({
		// Same-path changes (thread pagination's `?page=`) don't leave the page.
		shouldBlockFn: ({ current, next }) =>
			isDirty && !leaving.current && current.pathname !== next.pathname,
		enableBeforeUnload: () => isDirty && !leaving.current,
		withResolver: true,
	});

	return {
		allowLeave: () => {
			leaving.current = true;
		},
		modal: (
			<UnsavedChangesModal
				isOpen={blocker.status === "blocked"}
				onStay={() => blocker.reset?.()}
				onLeave={() => blocker.proceed?.()}
			/>
		),
	};
}
