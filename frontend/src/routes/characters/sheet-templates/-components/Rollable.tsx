import clsx from "clsx";
import {
	type CSSProperties,
	type MouseEvent,
	type ReactNode,
	useContext,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import {
	Button,
	Dialog,
	DialogTrigger,
	Focusable,
	Popover,
	Tooltip,
	TooltipTrigger,
} from "react-aria-components";
import DieOutlineIcon from "#/components/DieOutlineIcon";
import { usePopoverToggle } from "#/lib/use-popover-toggle";
import styles from "./char-sheet.module.css";
import { DesignContext, type DesignNodeProps } from "./design-node";
import { useRefResolver } from "./loop-context";
import {
	type AdvantageChoice,
	applyAdvantage,
	type BuildRollResult,
	buildRoll,
	isInteractiveTarget,
} from "./roll";
import { useOnRoll, useRollBlockedReason } from "./roll-context";
import { useSheetMode, useSheetSubscribe } from "./sheet-values";
import type { RollIconAnchor, RollSpec } from "./types";

const NOTICE_MS = 5000;

const ANCHOR_PERCENT: Record<RollIconAnchor, string> = {
	start: "0%",
	middle: "50%",
	end: "100%",
};

/** What an element needs to become rollable; null in edit mode (no roll UI at all). */
export interface RollableState {
	className: string;
	style: CSSProperties;
	/** Click handler for the element's root: forwards to the roll unless an interactive descendant was hit. */
	onClick?: (e: MouseEvent<HTMLElement>) => void;
	icon: ReactNode;
}

/** Where an icon goes when `roll.icon` sets neither axis; a `group` has no one text to follow. */
export type DefaultRollPlace = "after-text" | "right-middle";

function placeIcon(
	{ icon }: RollSpec,
	fallback: DefaultRollPlace,
): { className: string; style: CSSProperties } {
	const placed = icon?.x != null || icon?.y != null;
	if (!placed && fallback === "after-text") {
		return {
			className: clsx(styles["rollable"], styles["rollable--after-text"]),
			style: {},
		};
	}
	return {
		className: styles["rollable"],
		style: {
			"--roll-x": ANCHOR_PERCENT[icon?.x ?? (placed ? "start" : "end")],
			"--roll-y": ANCHOR_PERCENT[icon?.y ?? "middle"],
		} as CSSProperties,
	};
}

/**
 * Builds the roll reactively in display mode and returns the root class / click
 * handler / icon; null in edit mode. Without a `RollContext` handler the icon
 * shows the dice but isn't clickable. In design mode the icon only marks where
 * it will sit, so a click still selects the block.
 */
export function useRollable(
	roll: RollSpec,
	fallbackReason: string,
	defaultPlace: DefaultRollPlace,
): RollableState | null {
	const mode = useSheetMode();
	const design = useContext(DesignContext);
	const resolve = useRefResolver();
	const subscribe = useSheetSubscribe();
	const onRoll = useOnRoll();
	const blockedReason = useRollBlockedReason();
	const [open, setOpen] = useState(false);
	// Why the host refused the last roll (e.g. the post is full); clears itself.
	const [notice, setNotice] = useState<string | null>(null);
	useEffect(() => {
		if (notice == null) return;
		const timer = setTimeout(() => setNotice(null), NOTICE_MS);
		return () => clearTimeout(timer);
	}, [notice]);

	// Serialised so the snapshot is a primitive and an unchanged roll doesn't re-render.
	const snapshot = useSyncExternalStore(subscribe, () =>
		mode === "display" && !design
			? JSON.stringify(buildRoll(roll, resolve, fallbackReason))
			: "",
	);
	const built: BuildRollResult | null = snapshot ? JSON.parse(snapshot) : null;
	const error = built != null && "error" in built ? built.error : null;

	useEffect(() => {
		if (import.meta.env.DEV && error != null) {
			console.warn(`[sheet] roll "${fallbackReason}": ${error}`);
		}
	}, [error, fallbackReason]);

	const place = placeIcon(roll, defaultPlace);

	if (design) {
		return {
			...place,
			icon: (
				<span className={styles["roll-icon"]} aria-hidden="true">
					<DieOutlineIcon />
				</span>
			),
		};
	}

	// No host to take the roll and nothing to explain (a plain sheet page, as
	// opposed to a thread with rolls off): an icon would promise something that
	// can't happen.
	if (built == null || (onRoll == null && blockedReason == null)) return null;

	const clickable = error == null && onRoll != null;
	const fire = (choice: AdvantageChoice) => {
		if (error != null || onRoll == null) return;
		const ok = built as Exclude<BuildRollResult, { error: string }>;
		const refusal = onRoll({
			dice: ok.advantage ? applyAdvantage(ok.dice, choice) : ok.dice,
			reason: ok.reason,
			mode: ok.mode,
		});
		setNotice(typeof refusal === "string" ? refusal : null);
		setOpen(false);
	};

	return {
		className: clsx(place.className, clickable && styles["rollable--clickable"]),
		style: place.style,
		onClick: (e) => {
			if (!clickable) return;
			if (isInteractiveTarget(e.target, e.currentTarget)) return;
			if (!("error" in built) && built.advantage) setOpen(true);
			else fire("normal");
		},
		icon: (
			<>
				<RollIcon
					built={built}
					clickable={clickable}
					blockedReason={blockedReason}
					fire={fire}
					open={open}
					setOpen={setOpen}
				/>
				{notice != null && (
					<span role="alert" className={styles["roll-notice"]}>
						{notice}
					</span>
				)}
			</>
		),
	};
}

function describe(built: BuildRollResult): string {
	if ("error" in built) return `Can't roll: ${built.error}`;
	const advice = built.advantage ? " (advantage or disadvantage)" : "";
	return built.reason
		? `Roll ${built.reason}: ${built.dice}${advice}`
		: `Roll ${built.dice}${advice}`;
}

interface RollIconProps {
	built: BuildRollResult;
	clickable: boolean;
	/** Why the host can't take rolls; appended to the tooltip. */
	blockedReason: string | undefined;
	fire: (choice: AdvantageChoice) => void;
	open: boolean;
	setOpen: (open: boolean) => void;
}

function RollIcon({
	built,
	clickable,
	blockedReason,
	fire,
	open,
	setOpen,
}: RollIconProps) {
	const description = describe(built);
	const text = blockedReason ? `${description}. ${blockedReason}` : description;
	const isError = "error" in built;
	const tooltip = (
		<Tooltip className={styles["roll-tooltip"]} offset={6}>
			{text}
		</Tooltip>
	);

	// Not clickable (no host handler, or a broken roll): keep the icon and its
	// tooltip reachable, without pretending to be a control.
	if (!clickable) {
		return (
			<TooltipTrigger delay={200}>
				<Focusable>
					<span
						className={clsx(styles["roll-icon"], isError && styles["roll-icon--error"])}
						role="img"
						aria-label={text}
					>
						<DieOutlineIcon />
					</span>
				</Focusable>
				{tooltip}
			</TooltipTrigger>
		);
	}

	if (!isError && built.advantage) {
		return <AdvantageRoll text={text} fire={fire} open={open} setOpen={setOpen} />;
	}

	return (
		<TooltipTrigger delay={200}>
			<Button
				className={styles["roll-icon"]}
				aria-label={text}
				onPress={() => fire("normal")}
			>
				<DieOutlineIcon />
			</Button>
			{tooltip}
		</TooltipTrigger>
	);
}

const ADVANTAGE_CHOICES: { choice: AdvantageChoice; label: string }[] = [
	{ choice: "advantage", label: "Advantage" },
	{ choice: "normal", label: "Normal" },
	{ choice: "disadvantage", label: "Disadvantage" },
];

function AdvantageRoll({
	text,
	fire,
	open,
	setOpen,
}: {
	text: string;
	fire: (choice: AdvantageChoice) => void;
	open: boolean;
	setOpen: (open: boolean) => void;
}) {
	const triggerRef = useRef<HTMLButtonElement>(null);
	const popoverRef = useRef<HTMLElement>(null);

	// Non-modal so opening it doesn't lock page scrolling, so an outside press
	// must close it by hand. `usePopoverToggle` lets the trigger press close it
	// again.
	const toggle = usePopoverToggle(open, setOpen);
	useEffect(() => {
		if (!open) return;
		const closeOnOutsidePress = (e: PointerEvent) => {
			const target = e.target as Node;
			if (popoverRef.current?.contains(target)) return;
			if (triggerRef.current?.contains(target)) return;
			setOpen(false);
		};
		const closeOnEscape = (e: KeyboardEvent) => {
			if (e.key === "Escape") setOpen(false);
		};
		document.addEventListener("pointerdown", closeOnOutsidePress);
		document.addEventListener("keydown", closeOnEscape);
		return () => {
			document.removeEventListener("pointerdown", closeOnOutsidePress);
			document.removeEventListener("keydown", closeOnEscape);
		};
	}, [open, setOpen]);

	return (
		<DialogTrigger isOpen={open} onOpenChange={toggle.onOpenChange}>
			<TooltipTrigger delay={200} isDisabled={open}>
				<Button
					ref={triggerRef}
					className={styles["roll-icon"]}
					aria-label={text}
					onPressStart={toggle.onPressStart}
				>
					<DieOutlineIcon />
				</Button>
				<Tooltip className={styles["roll-tooltip"]} offset={6}>
					{text}
				</Tooltip>
			</TooltipTrigger>
			<Popover
				ref={popoverRef}
				className={styles["roll-popover"]}
				placement="bottom"
				offset={6}
				isNonModal
			>
				<Dialog className={styles["roll-choices"]} aria-label="Roll with advantage?">
					{ADVANTAGE_CHOICES.map(({ choice, label }) => (
						<Button
							key={choice}
							className={styles["roll-choice"]}
							onPress={() => fire(choice)}
						>
							{label}
						</Button>
					))}
				</Dialog>
			</Popover>
		</DialogTrigger>
	);
}

interface RollableProps {
	roll: RollSpec;
	/** The element's own text, used when the roll has no `reason`. */
	fallbackReason: string;
	/** Author classes / styles; moved onto the wrapper in display mode so layout rules still hit the box the icon anchors to. */
	className?: string;
	style?: CSSProperties;
	/** The wrapped element is a `label`; it keeps its fixed label column in an inline group. */
	isLabel?: boolean;
	/** Goes on the wrapper when there is one, else on the element via `children`. */
	"data-sheet-node"?: string;
	children: (props: RollableChildProps) => ReactNode;
}

export type RollableChildProps = {
	className?: string;
	style?: CSSProperties;
} & DesignNodeProps;

/**
 * Wraps a leaf element (`text`, `label`) so it can be rolled. In edit mode it
 * renders the element as-is. In display mode it adds a positioned wrapper that
 * takes over the author's `className` / `style` and holds the icon — the icon
 * can't live inside the element itself (a `label` may not contain a button).
 * `group` doesn't use this: it already has a root `div` and calls `useRollable`.
 */
export function Rollable({
	roll,
	fallbackReason,
	className,
	style,
	isLabel,
	"data-sheet-node": sheetNode,
	children,
}: RollableProps) {
	const rollable = useRollable(roll, fallbackReason, "after-text");
	if (rollable == null) {
		return <>{children({ className, style, "data-sheet-node": sheetNode })}</>;
	}
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the click is a pointer convenience over the icon button, which is the keyboard / assistive-tech route
		// biome-ignore lint/a11y/useKeyWithClickEvents: see above
		<span
			className={clsx(
				rollable.className,
				isLabel && styles["rollable--label"],
				className,
			)}
			style={{ ...style, ...rollable.style }}
			onClick={rollable.onClick}
			data-sheet-node={sheetNode}
		>
			{children({})}
			{rollable.icon}
		</span>
	);
}
