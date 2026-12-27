import { type KeyboardEvent, useState } from "react";
import { isValidColumnTrack } from "../-components/style-allowlist";
import type { SheetElement } from "../-components/types";
import styles from "./builder.module.css";
import { SyncedInput } from "./SyncedField";

const NEW_TRACK = "1fr";

/**
 * How many cells the widest row of a table renders, or `null` when it has no
 * rows to compare. A template grid's rows start with a synthesized label cell.
 */
export function widestRowCells(node: SheetElement): number | null {
	if (node.type === "template_grid") return 1 + (node.template?.length ?? 0);
	if (node.type === "repeater") return node.content?.length ?? 0;
	if (node.type !== "grid") return null;
	const widths = (node.content ?? []).flatMap((row) =>
		row.type === "grid_row" ? [row.content?.length ?? 0] : [],
	);
	return widths.length > 0 ? Math.max(...widths) : null;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function validateTrack(raw: string): string | null {
	if (raw === "") return "Track is required.";
	if (!isValidColumnTrack(raw)) {
		return `"${raw}" is not an allowed track size.`;
	}
	return null;
}

/**
 * The `columns` track list of a table. An entry that isn't an allowed track is
 * never written; it stays in its box with an error until it is fixed.
 */
export function ColumnsEditor({
	columns,
	widestRow,
	onChange,
}: {
	columns: readonly string[];
	/** From `widestRowCells`; `null` when there is nothing to compare against. */
	widestRow: number | null;
	onChange: (next: string[]) => void;
}) {
	const [errors, setErrors] = useState<Record<number, string>>({});

	const restructure = (next: string[]) => {
		setErrors({});
		onChange(next);
	};

	const commit = (index: number, raw: string) => {
		const track = raw.trim();
		const message = validateTrack(track);
		setErrors((current) => {
			const { [index]: _cleared, ...rest } = current;
			return message === null ? rest : { ...rest, [index]: message };
		});
		if (message === null && track !== columns[index]) {
			onChange(columns.map((entry, i) => (i === index ? track : entry)));
		}
	};

	const move = (index: number, delta: -1 | 1) => {
		const next = [...columns];
		const [track] = next.splice(index, 1);
		if (track !== undefined) next.splice(index + delta, 0, track);
		restructure(next);
	};

	const commitOnEnter = (index: number) => (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key !== "Enter") return;
		e.preventDefault();
		commit(index, e.currentTarget.value);
	};

	let comparison = "";
	if (columns.length > 0 && widestRow !== null) {
		comparison =
			columns.length === widestRow
				? ", matching the widest row"
				: `; the widest row has ${plural(widestRow, "cell")}`;
	}

	return (
		<fieldset className={styles["items-editor"]}>
			<legend className={styles["items-heading"]}>Columns</legend>
			<ul className={styles["items-list"]}>
				{columns.map((track, index) => {
					const error = errors[index];
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: tracks have no identity beyond their position
						<li key={index} className={styles["item-row"]}>
							<div className={styles["item-fields"]}>
								<SyncedInput
									name={`grid_column_${index}`}
									aria-label={`Column ${index + 1} size`}
									className={error ? "field-invalid" : undefined}
									value={track}
									aria-invalid={error ? true : undefined}
									aria-describedby={error ? `column-error-${index}` : undefined}
									onBlur={(e) => commit(index, e.currentTarget.value)}
									onKeyDown={commitOnEnter(index)}
								/>
							</div>
							<div className={styles["item-actions"]}>
								<button
									type="button"
									aria-label={`Move column ${index + 1} up`}
									disabled={index === 0}
									onClick={() => move(index, -1)}
								>
									↑
								</button>
								<button
									type="button"
									aria-label={`Move column ${index + 1} down`}
									disabled={index === columns.length - 1}
									onClick={() => move(index, 1)}
								>
									↓
								</button>
								<button
									type="button"
									aria-label={`Remove column ${index + 1}`}
									onClick={() => restructure(columns.filter((_, i) => i !== index))}
								>
									×
								</button>
							</div>
							{error ? (
								<div className="error" role="alert" id={`column-error-${index}`}>
									{error}
								</div>
							) : null}
						</li>
					);
				})}
			</ul>
			<div className={styles["item-add"]}>
				<button type="button" onClick={() => restructure([...columns, NEW_TRACK])}>
					Add column
				</button>
			</div>
			<p className={styles["field-note"]}>
				{plural(columns.length, "track")}
				{comparison}.
			</p>
			<p className={styles["field-note"]}>
				One size per column, left to right. Allowed: a length (<code>3rem</code>,{" "}
				<code>120px</code>, <code>0</code>), <code>1fr</code>, <code>auto</code>,{" "}
				<code>min-content</code>, <code>max-content</code>,{" "}
				<code>var(--char-sheet-label-col)</code> (the shared label column width),{" "}
				<code>minmax(4rem, 1fr)</code>, or <code>repeat(3, 1fr)</code>.{" "}
				<code>calc()</code> is not allowed. With no columns, a table gets a label column
				and one flexible column.
			</p>
		</fieldset>
	);
}
