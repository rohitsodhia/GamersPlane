import clsx from "clsx";
import { type ReactNode, type Ref, useEffect, useRef } from "react";
import { Button, Dialog, DialogTrigger, Popover } from "react-aria-components";
import { usePopoverToggle } from "#/lib/use-popover-toggle";
import styles from "./builder.module.css";
import { PALETTE, type PaletteEntry, type PaletteGroup } from "./descriptors";
import type { Layout } from "./paths";
import { canInsertEntry, describeTarget, type InsertTarget } from "./targets";

const GROUPS: PaletteGroup[] = [
	"Layout",
	"Fields",
	"Text",
	"Tables and lists",
	"Advanced",
];
const COLLAPSED_GROUP: PaletteGroup = "Advanced";

export interface TriggerProps {
	ref: Ref<HTMLButtonElement>;
	onPressStart: () => void;
}

/**
 * Palette entries grouped by palette group, in a popover. Give it either a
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
	onInsert: (entry: PaletteEntry) => void;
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
		entries: PALETTE.filter((entry) => entry.group === group).map((entry) => ({
			entry,
			enabled: canInsertEntry(schema, target, entry),
		})),
	}));
	const firstEnabled = groups
		.filter((g) => g.group !== COLLAPSED_GROUP)
		.flatMap((g) => g.entries)
		.find((e) => e.enabled)?.entry.id;

	const renderEntries = (entries: (typeof groups)[number]["entries"]) => (
		<ul className={styles["add-list"]}>
			{entries.map(({ entry, enabled }) => (
				<li key={entry.id}>
					<Button
						className={styles["add-item"]}
						aria-label={entry.label}
						aria-description={entry.description || undefined}
						isDisabled={!enabled}
						autoFocus={entry.id === firstEnabled}
						onPress={() => onInsert(entry)}
					>
						{entry.label}
						{entry.description ? (
							<span className={styles["add-item-description"]}>
								{entry.description}
							</span>
						) : null}
					</Button>
				</li>
			))}
		</ul>
	);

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
				{target.parentPath === null ? (
					<p className={styles["add-target"]}>
						The top of the sheet takes only Sections, Rows, Columns, and Collapsibles.
					</p>
				) : null}
				{groups.map(({ group, entries }) =>
					group === COLLAPSED_GROUP ? (
						<details key={group} className={styles["add-advanced"]}>
							<summary>{group}</summary>
							{renderEntries(entries)}
						</details>
					) : (
						<section key={group} aria-labelledby={`add-group-${group}`}>
							<h3 id={`add-group-${group}`} className={styles["add-group"]}>
								{group}
							</h3>
							{renderEntries(entries)}
						</section>
					),
				)}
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
