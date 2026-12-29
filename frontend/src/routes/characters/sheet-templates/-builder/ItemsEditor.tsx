import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { GridItem } from "../-components/types";
import styles from "./builder.module.css";
import { keyError, nextFreeName } from "./names";
import { SyncedInput } from "./SyncedField";

const slugify = (label: string) =>
	label
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "") || "item";

function newItem(items: readonly GridItem[]): GridItem {
	const labels = new Set(items.map((item) => item.label));
	let n = items.length + 1;
	while (labels.has(`Item ${n}`)) n++;
	const label = `Item ${n}`;
	return { key: nextFreeName(slugify(label), new Set(items.map((i) => i.key))), label };
}

function validateKey(raw: string, others: readonly string[]): string | null {
	if (raw === "") return "Key is required.";
	const invalid = keyError(raw);
	if (invalid) return invalid;
	if (others.includes(raw)) return `"${raw}" is already used by another row.`;
	return null;
}

interface Row {
	/** The `<li>` key, so a row's inputs stay with it. */
	token: number;
	item: GridItem;
}

/**
 * Carries each row's token over to the new list. An item has nothing that never
 * changes (a save mints the id, and the key and label are editable), so match on
 * each in turn, then on position for what is left.
 */
function matchRows(previous: readonly Row[], items: readonly GridItem[]): Row[] {
	const unused = new Set(previous);
	const matches: (Row | undefined)[] = items.map(() => undefined);
	const claim = (fits: (row: Row, item: GridItem, index: number) => boolean) => {
		items.forEach((item, index) => {
			if (matches[index]) return;
			const found = [...unused].find((row) => fits(row, item, index));
			if (!found) return;
			matches[index] = found;
			unused.delete(found);
		});
	};
	claim((row, item) => item.id !== undefined && row.item.id === item.id);
	claim((row, item) => row.item.key === item.key);
	claim((row, item) => row.item.label === item.label);
	claim((row, _item, index) => previous.indexOf(row) === index);

	let next = Math.max(-1, ...previous.map((row) => row.token));
	return items.map((item, index) => ({
		token: matches[index]?.token ?? ++next,
		item,
	}));
}

function useRowTokens(items: readonly GridItem[]): number[] {
	const [state, setState] = useState(() => ({ items, rows: matchRows([], items) }));
	let { rows } = state;
	if (state.items !== items) {
		rows = matchRows(rows, items);
		setState({ items, rows });
	}
	return rows.map((row) => row.token);
}

/**
 * The rows of a template grid. Keys name where each row's saved values live, so
 * they change only when edited here, never as a side effect of a label edit.
 */
export function ItemsEditor({
	items,
	focusItem,
	onChange,
}: {
	items: readonly GridItem[];
	/** A new object per request, so a repeat for the same row refocuses it. */
	focusItem?: { index: number } | null;
	onChange: (next: GridItem[]) => void;
}) {
	const [errors, setErrors] = useState<Record<string, string>>({});
	const labelInputs = useRef<(HTMLInputElement | null)[]>([]);
	const tokens = useRowTokens(items);

	useEffect(() => {
		if (!focusItem) return;
		const input = labelInputs.current[focusItem.index];
		input?.focus();
		input?.select();
	}, [focusItem]);

	const setError = (id: string, message: string | null) =>
		setErrors((current) => {
			const { [id]: _cleared, ...rest } = current;
			return message === null ? rest : { ...rest, [id]: message };
		});

	const restructure = (next: GridItem[]) => {
		setErrors({});
		onChange(next);
	};

	const edit = (index: number, patch: Partial<GridItem>) =>
		onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

	const commitLabel = (index: number, raw: string) => {
		const label = raw.trim();
		const id = `label-${index}`;
		if (label === "") {
			setError(id, "Label is required.");
			return;
		}
		setError(id, null);
		if (label !== items[index]?.label) edit(index, { label });
	};

	const commitKey = (index: number, raw: string) => {
		const key = raw.trim();
		const id = `key-${index}`;
		const message = validateKey(
			key,
			items.filter((_, i) => i !== index).map((item) => item.key),
		);
		if (message) {
			setError(id, message);
			return;
		}
		setError(id, null);
		if (key !== items[index]?.key) edit(index, { key });
	};

	const move = (index: number, delta: -1 | 1) => {
		const next = [...items];
		const [item] = next.splice(index, 1);
		if (item) next.splice(index + delta, 0, item);
		restructure(next);
	};

	const commitOnEnter =
		(commit: (index: number, raw: string) => void, index: number) =>
		(e: KeyboardEvent<HTMLInputElement>) => {
			if (e.key !== "Enter") return;
			e.preventDefault();
			commit(index, e.currentTarget.value);
		};

	return (
		<fieldset className={styles["items-editor"]}>
			<legend className={styles["items-heading"]}>Items</legend>
			<ul className={styles["items-list"]}>
				{items.map((item, index) => {
					const labelError = errors[`label-${index}`];
					const keyError = errors[`key-${index}`];
					return (
						<li key={tokens[index]} className={styles["item-row"]}>
							<div className={styles["item-fields"]}>
								<SyncedInput
									ref={(el) => {
										labelInputs.current[index] = el;
									}}
									name={`grid_item_label_${index}`}
									aria-label={`Row ${index + 1} label`}
									className={labelError ? "field-invalid" : undefined}
									value={item.label}
									aria-invalid={labelError ? true : undefined}
									aria-describedby={
										labelError ? `item-label-error-${index}` : undefined
									}
									onBlur={(e) => commitLabel(index, e.currentTarget.value)}
									onKeyDown={commitOnEnter(commitLabel, index)}
								/>
								<SyncedInput
									name={`grid_item_key_${index}`}
									aria-label={`Row ${index + 1} key`}
									className={`${styles["item-key"]} ${keyError ? "field-invalid" : ""}`}
									value={item.key}
									aria-invalid={keyError ? true : undefined}
									aria-describedby={keyError ? `item-key-error-${index}` : undefined}
									onBlur={(e) => commitKey(index, e.currentTarget.value)}
									onKeyDown={commitOnEnter(commitKey, index)}
								/>
							</div>
							<div className={styles["item-actions"]}>
								<button
									type="button"
									aria-label={`Move row ${index + 1} up`}
									disabled={index === 0}
									onClick={() => move(index, -1)}
								>
									↑
								</button>
								<button
									type="button"
									aria-label={`Move row ${index + 1} down`}
									disabled={index === items.length - 1}
									onClick={() => move(index, 1)}
								>
									↓
								</button>
								<button
									type="button"
									aria-label={`Remove row ${index + 1}`}
									onClick={() => restructure(items.filter((_, i) => i !== index))}
								>
									×
								</button>
							</div>
							{labelError ? (
								<div className="error" role="alert" id={`item-label-error-${index}`}>
									{labelError}
								</div>
							) : null}
							{keyError ? (
								<div className="error" role="alert" id={`item-key-error-${index}`}>
									{keyError}
								</div>
							) : null}
						</li>
					);
				})}
			</ul>
			<div className={styles["item-add"]}>
				<button type="button" onClick={() => restructure([...items, newItem(items)])}>
					Add row
				</button>
			</div>
			<p className={styles["field-note"]}>
				The second box is each row's key. Saved values are stored under it, so changing
				a key detaches them, and references to the old key aren't updated. Fix them in
				the Code tab.
			</p>
		</fieldset>
	);
}
