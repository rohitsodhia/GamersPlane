import { autoUpdate, offset, shift, size, useFloating } from "@floating-ui/react";
import { ArrowDown, ArrowUp, EllipsisVertical, X } from "lucide-react";
import {
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { pinRow, rowState, subscribeActiveRow, toggleRowMenu } from "./active-row";
import styles from "./char-sheet.module.css";
import { scrollRowIntoView } from "./row-focus";
import { firstLine, visibleBox } from "./row-reference";

/** How far ⋮ reaches back over the row; the rest of it hangs in the margin. */
const MENU_OVERLAP = 12;

interface RowControlsProps {
	index: number;
	count: number;
	onMove: (delta: -1 | 1) => void;
	/** Omitted when the row can't be removed from here. */
	onRemove?: () => void;
}

/**
 * The floating move / remove strip of one repeater row, and the ⋮ button that
 * opens it after a tap. Both must be direct children of that row: they take no
 * room there, but their place in the DOM is what puts the buttons after the
 * row's fields in the tab order.
 */
export function RowControls({ index, count, onMove, onRemove }: RowControlsProps) {
	const [row, setRow] = useState<HTMLElement | null>(null);
	const state = useSyncExternalStore(subscribeActiveRow, () => rowState(row));
	const byTouch = state === "closed" || state === "menu" || state === "open";
	const shown = state === "shown" || state === "open";
	const menuShown = state === "menu" || state === "open";

	const strip = useFloating({
		open: shown,
		strategy: "fixed",
		// After a tap it sits on the row's first line, ending where ⋮ begins.
		placement: byTouch ? "right" : "top-end",
		middleware: [
			offset(({ rects }) =>
				byTouch ? -(rects.floating.width + MENU_OVERLAP) : -rects.floating.height / 2,
			),
			!byTouch && shift({ padding: 4 }),
		],
		whileElementsMounted: shown ? autoUpdate : undefined,
	});
	const menu = useFloating({
		open: menuShown,
		strategy: "fixed",
		placement: "right",
		middleware: [
			offset(-MENU_OVERLAP),
			size({
				apply({ rects, elements }) {
					elements.floating.style.height = `${rects.reference.height}px`;
				},
			}),
		],
		whileElementsMounted: menuShown ? autoUpdate : undefined,
	});

	const stripRefs = strip.refs;
	const menuRefs = menu.refs;
	useEffect(() => {
		if (!row) return;
		stripRefs.setPositionReference(byTouch ? firstLine(row) : visibleBox(row));
		menuRefs.setPositionReference(firstLine(row));
	}, [row, byTouch, stripRefs, menuRefs]);

	const stripId = useId();
	const upRef = useRef<HTMLButtonElement>(null);
	const downRef = useRef<HTMLButtonElement>(null);
	const moved = useRef<{ from: number; delta: -1 | 1 } | null>(null);
	const atTop = index === 0;
	const atBottom = index === count - 1;

	useLayoutEffect(() => {
		const move = moved.current;
		if (!move || move.from === index || !row) return;
		moved.current = null;
		const up = move.delta < 0 ? !atTop : atBottom;
		(up ? upRef : downRef).current?.focus({ preventScroll: true });
		pinRow(row);
		scrollRowIntoView(row);
		strip.update();
		menu.update();
	});

	const move = (delta: -1 | 1) => {
		if (delta < 0 ? atTop : atBottom) return;
		moved.current = { from: index, delta };
		onMove(delta);
	};

	const position = index + 1;
	const label = `Row ${position} controls`;

	return (
		<>
			<button
				ref={menu.refs.setFloating}
				type="button"
				className={styles["row-menu"]}
				style={menu.floatingStyles}
				hidden={!byTouch}
				aria-label={label}
				aria-expanded={state === "open"}
				aria-controls={stripId}
				data-row-menu=""
				data-visible={menuShown && menu.isPositioned}
				onClick={() => row && toggleRowMenu(row)}
			>
				<EllipsisVertical aria-hidden="true" />
			</button>
			<fieldset
				ref={(node) => {
					strip.refs.setFloating(node);
					setRow(node?.parentElement ?? null);
				}}
				id={stripId}
				className={styles["row-controls"]}
				style={strip.floatingStyles}
				aria-label={label}
				inert={byTouch && !shown}
				data-row-controls=""
				data-by-touch={byTouch}
				data-visible={shown && strip.isPositioned}
			>
				{count > 1 && (
					<>
						<button
							ref={upRef}
							type="button"
							aria-label={`Move row ${position} up`}
							aria-disabled={atTop}
							onClick={() => move(-1)}
						>
							<ArrowUp aria-hidden="true" />
						</button>
						<button
							ref={downRef}
							type="button"
							aria-label={`Move row ${position} down`}
							aria-disabled={atBottom}
							onClick={() => move(1)}
						>
							<ArrowDown aria-hidden="true" />
						</button>
					</>
				)}
				{onRemove && (
					<button
						type="button"
						className={styles["row-controls-remove"]}
						aria-label={`Remove row ${position}`}
						data-row-action="remove"
						onClick={onRemove}
					>
						<X aria-hidden="true" />
					</button>
				)}
			</fieldset>
		</>
	);
}
