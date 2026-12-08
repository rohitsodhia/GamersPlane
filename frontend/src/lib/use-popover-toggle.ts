import { useRef } from "react";

/**
 * A non-modal RAC popover closes on blur, so pressing its trigger closes it and
 * the same press reopens it. This remembers the popover was open when the press
 * began and swallows that reopen. Every popover trigger needs this so a second
 * press closes it (`MenuTrigger` already does).
 *
 * Pass `onOpenChange` to the `DialogTrigger` and `onPressStart` to its `Button`.
 */
export function usePopoverToggle(isOpen: boolean, setOpen: (open: boolean) => void) {
	const wasOpenAtPress = useRef(false);
	return {
		onOpenChange: (next: boolean) => {
			if (next && wasOpenAtPress.current) {
				wasOpenAtPress.current = false;
				return;
			}
			setOpen(next);
		},
		onPressStart: () => {
			wasOpenAtPress.current = isOpen;
		},
	};
}
