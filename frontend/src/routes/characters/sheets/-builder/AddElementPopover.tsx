import clsx from "clsx";
import { type ReactNode, type Ref, useEffect, useRef } from "react";
import { Button, Dialog, DialogTrigger, Popover } from "react-aria-components";
import { usePopoverToggle } from "#/lib/use-popover-toggle";
import styles from "./builder.module.css";
import {
	DESCRIPTORS,
	ELEMENT_TYPES,
	type ElementType,
	type PaletteGroup,
} from "./descriptors";
import type { Layout } from "./paths";
import { canInsertType, describeTarget, type InsertTarget } from "./targets";

const GROUPS: PaletteGroup[] = ["Layout", "Fields", "Text", "Repeating"];

export interface TriggerProps {
	ref: Ref<HTMLButtonElement>;
	onPressStart: () => void;
}

/**
 * Element types grouped by palette group, in a popover. Give it either a
 * `trigger` (a RAC `Button` that spreads the props it is handed) or an
 * `anchorRef` to an element the caller manages, for a trigger that can't live
 * here.
 */
export function AddElementPopover({
	schema,
	target,
	isOpen,
	onOpenChange,
	onInsert,
	trigger,
	anchorRef,
	placement = "bottom start",
}: {
	schema: Layout;
	target: InsertTarget;
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
	onInsert: (type: ElementType) => void;
	trigger?: (props: TriggerProps) => ReactNode;
	anchorRef?: { current: HTMLElement | null };
	placement?: "bottom start" | "bottom end";
}) {
	const triggerRef = useRef<HTMLButtonElement>(null);
	const popoverRef = useRef<HTMLElement>(null);
	const toggle = usePopoverToggle(isOpen, onOpenChange);

	// Non-modal so opening it doesn't lock page scrolling, so an outside press
	// must close it by hand; the trigger's own press toggles it.
	useEffect(() => {
		if (!isOpen) return;
		const closeOnOutsidePress = (e: PointerEvent) => {
			const node = e.target as Node;
			if (popoverRef.current?.contains(node)) return;
			if (triggerRef.current?.contains(node) || anchorRef?.current?.contains(node))
				return;
			onOpenChange(false);
		};
		document.addEventListener("pointerdown", closeOnOutsidePress);
		return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
	}, [isOpen, onOpenChange, anchorRef]);

	const groups = GROUPS.map((group) => ({
		group,
		types: ELEMENT_TYPES.filter((type) => DESCRIPTORS[type].palette === group).map(
			(type) => ({ type, enabled: canInsertType(schema, target, type) }),
		),
	}));
	const firstEnabled = groups.flatMap((g) => g.types).find((t) => t.enabled)?.type;

	const popover = (
		<Popover
			ref={popoverRef}
			// Keep RAC's default class too: it carries the shared floating-panel surface.
			className={clsx("react-aria-Popover", styles["add-popover"])}
			placement={placement}
			offset={4}
			isNonModal
			{...(anchorRef ? { triggerRef: anchorRef, isOpen, onOpenChange } : {})}
		>
			<Dialog className={styles["add-dialog"]} aria-label="Add element">
				<p className={styles["add-target"]}>{describeTarget(target)}</p>
				{groups.map(({ group, types }) => (
					<section key={group} aria-labelledby={`add-group-${group}`}>
						<h3 id={`add-group-${group}`} className={styles["add-group"]}>
							{group}
						</h3>
						<ul className={styles["add-list"]}>
							{types.map(({ type, enabled }) => (
								<li key={type}>
									<Button
										className={styles["add-item"]}
										isDisabled={!enabled}
										autoFocus={type === firstEnabled}
										onPress={() => onInsert(type)}
									>
										{DESCRIPTORS[type].label}
									</Button>
								</li>
							))}
						</ul>
					</section>
				))}
			</Dialog>
		</Popover>
	);

	if (!trigger) return popover;
	return (
		<DialogTrigger isOpen={isOpen} onOpenChange={toggle.onOpenChange}>
			{trigger({ ref: triggerRef, onPressStart: toggle.onPressStart })}
			{popover}
		</DialogTrigger>
	);
}
