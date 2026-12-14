import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { GridItem } from "../-components/types";
import styles from "./builder.module.css";
import { nextFreeName } from "./names";

// Keys nest saved values (`stats.str.*`) and are written into formula refs, so
// whitespace and dots would break a path.
const KEY_PATTERN = /^[A-Za-z0-9_-]+$/;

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
	if (!KEY_PATTERN.test(raw)) {
		return "Use only letters, numbers, underscores, and hyphens.";
	}
	if (others.includes(raw)) return `"${raw}" is already used by another row.`;
	return null;
}

/**
 * The rows of a compact grid. Keys name where each row's saved values live, so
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
						<li key={item.id ?? item.key} className={styles["item-row"]}>
							<div className={styles["item-fields"]}>
								<input
									key={item.label}
									ref={(el) => {
										labelInputs.current[index] = el;
									}}
									name={`grid_item_label_${index}`}
									aria-label={`Row ${index + 1} label`}
									className={labelError ? "field-invalid" : undefined}
									defaultValue={item.label}
									aria-invalid={labelError ? true : undefined}
									aria-describedby={
										labelError ? `item-label-error-${index}` : undefined
									}
									onBlur={(e) => commitLabel(index, e.currentTarget.value)}
									onKeyDown={commitOnEnter(commitLabel, index)}
								/>
								<input
									key={item.key}
									name={`grid_item_key_${index}`}
									aria-label={`Row ${index + 1} key`}
									className={`${styles["item-key"]} ${keyError ? "field-invalid" : ""}`}
									defaultValue={item.key}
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
