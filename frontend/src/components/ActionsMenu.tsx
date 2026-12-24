import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button, Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import styles from "./ActionsMenu.module.css";
import GearIcon from "./GearIcon";

export type MenuAction = {
	label: string;
	onAction: () => void;
	disabled?: boolean;
};

// Renders nothing when there are no actions, so callers can pass a
// conditionally built list.
export function ActionsMenu({
	label,
	actions,
	icon,
	triggerClassName,
}: {
	/** Accessible name for the gear button, e.g. "Actions for ratcatcher". */
	label: string;
	actions: MenuAction[];
	/** Replaces the gear. */
	icon?: ReactNode;
	/** Replaces the icon-button styling, e.g. for a text trigger. */
	triggerClassName?: string;
}) {
	const [isOpen, setIsOpen] = useState(false);
	const popoverRef = useRef<HTMLElement>(null);

	// Non-modal so opening it doesn't lock page scrolling (which hides the
	// scrollbar), so an outside press closes it by hand. A press on the trigger
	// only ever opens it, and React's handlers run before this document
	// listener, so pressing the gear again closes the menu.
	useEffect(() => {
		if (!isOpen) return;
		const closeOnOutsidePress = (e: PointerEvent) => {
			if (popoverRef.current?.contains(e.target as Node)) return;
			setIsOpen(false);
		};
		document.addEventListener("pointerdown", closeOnOutsidePress);
		return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
	}, [isOpen]);

	if (actions.length === 0) return null;

	return (
		<MenuTrigger isOpen={isOpen} onOpenChange={setIsOpen}>
			<Button className={triggerClassName ?? styles["trigger"]} aria-label={label}>
				{icon ?? <GearIcon />}
			</Button>
			<Popover ref={popoverRef} placement="bottom end" isNonModal>
				<Menu
					items={actions.map((action) => ({ ...action, id: action.label }))}
					disabledKeys={actions
						.filter((action) => action.disabled)
						.map((action) => action.label)}
					onAction={(key) => actions.find((action) => action.label === key)?.onAction()}
				>
					{(action) => <MenuItem id={action.id}>{action.label}</MenuItem>}
				</Menu>
			</Popover>
		</MenuTrigger>
	);
}
