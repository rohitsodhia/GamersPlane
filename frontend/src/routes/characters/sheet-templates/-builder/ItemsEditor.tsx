import { type ReactNode, type Ref, useEffect, useRef } from "react";
import type { GridItem } from "../-components/types";
import styles from "./builder.module.css";
import { type Identity, ListEditor, useRowBox } from "./ListEditor";
import { keyError, nextFreeName } from "./names";

// Nothing on an item never changes: a save mints the id, and the rest is editable.
const IDENTITIES: readonly Identity<GridItem>[] = [
	(item) => item.id,
	(item) => item.key,
	(item) => item.label,
];

function newItem(items: readonly GridItem[]): GridItem {
	const labels = new Set(items.map((item) => item.label));
	let n = items.length + 1;
	while (labels.has(`Item ${n}`)) n++;
	const taken = new Set(items.map((item) => item.key));
	return { key: nextFreeName(`item_${n}`, taken), label: `Item ${n}` };
}

function validateKey(raw: string, others: readonly string[]): string | null {
	if (raw === "") return "Key is required.";
	const invalid = keyError(raw);
	if (invalid) return invalid;
	if (others.includes(raw)) return `"${raw}" is already used by another row.`;
	return null;
}

function ItemRow({
	item,
	index,
	otherKeys,
	labelRef,
	onChange,
	actions,
}: {
	item: GridItem;
	index: number;
	otherKeys: readonly string[];
	labelRef: Ref<HTMLInputElement>;
	onChange: (patch: Partial<GridItem>) => void;
	actions: ReactNode;
}) {
	const label = useRowBox({
		ref: labelRef,
		name: `grid_item_label_${index}`,
		"aria-label": `Row ${index + 1} label`,
		errorId: `item-label-error-${index}`,
		value: item.label,
		check: (text) => (text === "" ? "Label is required." : null),
		onChange: (next) => onChange({ label: next }),
	});
	const key = useRowBox({
		name: `grid_item_key_${index}`,
		"aria-label": `Row ${index + 1} key`,
		className: styles["item-key"],
		errorId: `item-key-error-${index}`,
		value: item.key,
		check: (text) => validateKey(text, otherKeys),
		onChange: (next) => onChange({ key: next }),
	});
	return (
		<>
			<div className={styles["item-fields"]}>
				{label.input}
				{key.input}
			</div>
			{actions}
			{label.error}
			{key.error}
		</>
	);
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
	const labelInputs = useRef<(HTMLInputElement | null)[]>([]);

	useEffect(() => {
		if (!focusItem) return;
		const input = labelInputs.current[focusItem.index];
		input?.focus();
		input?.select();
	}, [focusItem]);

	return (
		<ListEditor
			legend="Items"
			noun="row"
			entries={items}
			identities={IDENTITIES}
			newEntry={() => newItem(items)}
			onChange={onChange}
			renderRow={(item, index, actions) => (
				<ItemRow
					item={item}
					index={index}
					otherKeys={items.filter((_, i) => i !== index).map((other) => other.key)}
					labelRef={(el) => {
						labelInputs.current[index] = el;
					}}
					onChange={(patch) =>
						onChange(
							items.map((other, i) => (i === index ? { ...other, ...patch } : other)),
						)
					}
					actions={actions}
				/>
			)}
		>
			<p className={styles["field-note"]}>
				The second box is each row's key. Saved values are stored under it, so changing
				a key detaches them, and references to the old key aren't updated. Fix them in
				the Code tab.
			</p>
		</ListEditor>
	);
}
