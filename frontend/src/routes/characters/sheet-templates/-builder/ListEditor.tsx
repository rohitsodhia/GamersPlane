import clsx from "clsx";
import {
	type ComponentProps,
	type ReactNode,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import styles from "./builder.module.css";
import { SyncedInput } from "./SyncedField";
import { useDraft } from "./use-draft";

/** Reads something an entry may keep across a change made outside the list. */
export type Identity<T> = (entry: T) => string | undefined;

type RowAction = "up" | "down" | "remove";

interface Row<T> {
	/** The `<li>` key, so a row's inputs and draft stay with it. */
	token: number;
	entry: T;
}

/**
 * Carries each row's token over to the new list: match on each identity in
 * turn, then on position for what is left.
 */
function matchRows<T>(
	previous: readonly Row<T>[],
	entries: readonly T[],
	identities: readonly Identity<T>[],
): Row<T>[] {
	const unused = new Set(previous);
	const matches: (Row<T> | undefined)[] = entries.map(() => undefined);
	const claim = (fits: (row: Row<T>, entry: T, index: number) => boolean) => {
		entries.forEach((entry, index) => {
			if (matches[index]) return;
			const found = [...unused].find((row) => fits(row, entry, index));
			if (!found) return;
			matches[index] = found;
			unused.delete(found);
		});
	};
	for (const identity of identities) {
		claim((row, entry) => {
			const value = identity(entry);
			return value !== undefined && identity(row.entry) === value;
		});
	}
	claim((row, _entry, index) => previous.indexOf(row) === index);

	let next = Math.max(-1, ...previous.map((row) => row.token));
	return entries.map((entry, index) => ({
		token: matches[index]?.token ?? ++next,
		entry,
	}));
}

/** One box of a row: its `input`, and the `error` to show under the row. */
export function useRowBox({
	value,
	check,
	onChange,
	errorId,
	className,
	problem,
	...inputProps
}: Omit<ComponentProps<typeof SyncedInput>, "onChange"> & {
	/** Why the trimmed text can't be saved, or `null` when it can. */
	check: (text: string) => string | null;
	onChange: (text: string) => void;
	errorId: string;
	/** What is wrong with the stored value, shown until a rejection replaces it. */
	problem?: string | null;
}) {
	const draft = useDraft(value);
	const error = draft.error ?? problem ?? null;
	const commit = (raw: string) => {
		const text = raw.trim();
		const error = check(text);
		if (error) {
			draft.reject(raw, error);
			return;
		}
		draft.accept();
		if (text !== value) onChange(text);
	};
	return {
		input: (
			<SyncedInput
				{...inputProps}
				className={clsx(className, error && "field-invalid") || undefined}
				value={draft.value}
				aria-invalid={error ? true : undefined}
				aria-describedby={error ? errorId : undefined}
				onBlur={(e) => commit(e.currentTarget.value)}
				onKeyDown={(e) => {
					if (e.key !== "Enter") return;
					e.preventDefault();
					commit(e.currentTarget.value);
				}}
			/>
		),
		error: error ? (
			<div className="error" role="alert" id={errorId}>
				{error}
			</div>
		) : null,
	};
}

/** A list of rows that can be edited, reordered, removed, and added to. */
export function ListEditor<T>({
	legend,
	noun,
	entries,
	identities,
	newEntry,
	onChange,
	renderRow,
	children,
}: {
	legend: string;
	/** What one entry is called in the buttons' names. */
	noun: string;
	entries: readonly T[];
	identities: readonly Identity<T>[];
	newEntry: () => T;
	onChange: (next: T[]) => void;
	/** The row's boxes, then `actions`, then any errors. */
	renderRow: (entry: T, index: number, actions: ReactNode) => ReactNode;
	/** Notes under the list. */
	children: ReactNode;
}) {
	const [state, setState] = useState(() => ({
		entries,
		rows: matchRows([], entries, identities),
		// The order a move or removal asked for, until the new entries arrive.
		asked: null as Row<T>[] | null,
	}));
	let { rows } = state;
	if (state.entries !== entries) {
		rows = matchRows(state.asked ?? rows, entries, identities);
		setState({ entries, rows, asked: null });
	}

	const listRef = useRef<HTMLUListElement>(null);
	const addRef = useRef<HTMLButtonElement>(null);
	// Where focus goes on the render a press causes. Not tied to `rows`: swapping
	// two identical entries changes none, and the request must not wait around.
	const pendingFocus = useRef<{ index: number; action: RowAction } | null>(null);

	// A button that becomes disabled, or goes with its row, drops focus to the page.
	useLayoutEffect(() => {
		const wanted = pendingFocus.current;
		if (!wanted) return;
		pendingFocus.current = null;
		const row = listRef.current?.children[Math.min(wanted.index, rows.length - 1)];
		const button = (action: RowAction) =>
			row?.querySelector<HTMLButtonElement>(`[data-row-action="${action}"]:enabled`);
		(
			button(wanted.action) ??
			button(wanted.action === "up" ? "down" : "up") ??
			addRef.current
		)?.focus();
	});

	// Entries can be indistinguishable, so matching alone can't follow these.
	const reorder = (next: Row<T>[]) => {
		const reordered = next.map((row) => row.entry);
		// Swapping equal entries leaves the document as it was, so no new entries
		// arrive and the rows have to move now.
		if (JSON.stringify(reordered) === JSON.stringify(entries)) {
			setState({ ...state, rows: next });
		} else {
			setState({ ...state, asked: next });
		}
		onChange(reordered);
	};

	const move = (index: number, delta: -1 | 1) => {
		const next = [...rows];
		next.splice(index + delta, 0, ...next.splice(index, 1));
		pendingFocus.current = {
			index: index + delta,
			action: delta < 0 ? "up" : "down",
		};
		reorder(next);
	};

	const remove = (index: number) => {
		pendingFocus.current = { index, action: "remove" };
		reorder(rows.filter((_, i) => i !== index));
	};

	return (
		<fieldset className={styles["items-editor"]}>
			<legend className={styles["items-heading"]}>{legend}</legend>
			<ul ref={listRef} className={styles["items-list"]}>
				{rows.map(({ token, entry }, index) => (
					<li key={token} className={styles["item-row"]}>
						{renderRow(
							entry,
							index,
							<div className={styles["item-actions"]}>
								<button
									type="button"
									className={styles["compact-button"]}
									data-row-action="up"
									aria-label={`Move ${noun} ${index + 1} up`}
									disabled={index === 0}
									onClick={() => move(index, -1)}
								>
									↑
								</button>
								<button
									type="button"
									className={styles["compact-button"]}
									data-row-action="down"
									aria-label={`Move ${noun} ${index + 1} down`}
									disabled={index === rows.length - 1}
									onClick={() => move(index, 1)}
								>
									↓
								</button>
								<button
									type="button"
									className={styles["compact-button"]}
									data-row-action="remove"
									aria-label={`Remove ${noun} ${index + 1}`}
									onClick={() => remove(index)}
								>
									×
								</button>
							</div>,
						)}
					</li>
				))}
			</ul>
			<div className={styles["item-add"]}>
				<button
					ref={addRef}
					type="button"
					className={styles["compact-button"]}
					onClick={() => onChange([...entries, newEntry()])}
				>
					Add {noun}
				</button>
			</div>
			{children}
		</fieldset>
	);
}
