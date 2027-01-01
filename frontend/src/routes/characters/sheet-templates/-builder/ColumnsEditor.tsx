import type { ReactNode } from "react";
import { takesColumn } from "../-components/header-match";
import { isValidColumnTrack } from "../-components/style-allowlist";
import type { SheetElement } from "../-components/types";
import styles from "./builder.module.css";
import { type Identity, ListEditor, useRowBox } from "./ListEditor";

const NEW_TRACK = "1fr";

const IDENTITIES: readonly Identity<string>[] = [(track) => track];

const columnCells = (cells: SheetElement[] | undefined) =>
	(cells ?? []).filter(takesColumn).length;

/**
 * How many columns the widest row of a table fills, or `null` when it has no
 * rows to compare. A template grid's rows start with a synthesized label cell.
 */
export function widestRowCells(node: SheetElement): number | null {
	if (node.type === "template_grid") return 1 + columnCells(node.template);
	if (node.type === "repeater") return columnCells(node.content);
	if (node.type !== "grid") return null;
	const widths = (node.content ?? []).flatMap((row) =>
		row.type === "grid_row" ? [columnCells(row.content)] : [],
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

function ColumnRow({
	track,
	index,
	onChange,
	actions,
}: {
	track: string;
	index: number;
	onChange: (next: string) => void;
	actions: ReactNode;
}) {
	const box = useRowBox({
		name: `grid_column_${index}`,
		"aria-label": `Column ${index + 1} size`,
		errorId: `column-error-${index}`,
		value: track,
		check: validateTrack,
		onChange,
	});
	return (
		<>
			<div className={styles["item-fields"]}>{box.input}</div>
			{actions}
			{box.error}
		</>
	);
}

/**
 * The `columns` track list of a table, or, with none, the offer to set one. An
 * entry that isn't an allowed track is never written; it stays in its box with
 * an error until it is fixed.
 */
export function ColumnsEditor({
	columns,
	automatic,
	isTable,
	widestRow,
	onChange,
}: {
	columns: readonly string[];
	/** The derived tracks, which custom widths start from. */
	automatic: readonly string[];
	/** False for a repeater whose rows are only a table once it has `columns`. */
	isTable: boolean;
	/** From `widestRowCells`; `null` when there is nothing to compare against. */
	widestRow: number | null;
	/** An empty list removes `columns`. */
	onChange: (next: string[]) => void;
}) {
	if (columns.length === 0) {
		return (
			<fieldset className={styles["items-editor"]}>
				<legend className={styles["items-heading"]}>Columns</legend>
				<p className={styles["field-note"]}>
					{isTable
						? "Automatic: each column is sized by what it holds."
						: "These rows aren't a table. Set Row layout to Table, or use custom widths, to make them one."}
				</p>
				<div>
					<button
						type="button"
						className={styles["compact-button"]}
						onClick={() =>
							onChange(automatic.length > 0 ? [...automatic] : [NEW_TRACK])
						}
					>
						Use custom widths
					</button>
				</div>
			</fieldset>
		);
	}

	let comparison = "";
	if (widestRow !== null) {
		comparison =
			columns.length === widestRow
				? ", matching the widest row"
				: `; the widest row has ${plural(widestRow, "cell")}`;
	}

	return (
		<ListEditor
			legend="Columns"
			noun="column"
			entries={columns}
			identities={IDENTITIES}
			newEntry={() => NEW_TRACK}
			onChange={onChange}
			renderRow={(track, index, actions) => (
				<ColumnRow
					track={track}
					index={index}
					onChange={(next) =>
						onChange(columns.map((other, i) => (i === index ? next : other)))
					}
					actions={actions}
				/>
			)}
		>
			<p className={styles["field-note"]}>
				{plural(columns.length, "track")}
				{comparison}.
			</p>
			<p className={styles["field-note"]}>
				One size per column, left to right. Allowed: a length (<code>3rem</code>,{" "}
				<code>120px</code>, <code>0</code>), <code>1fr</code>, <code>auto</code>,{" "}
				<code>min-content</code>, <code>max-content</code>,{" "}
				<code>var(--char-sheet-label-col)</code> (the shared label column width),{" "}
				<code>minmax(4rem, 1fr)</code>, <code>fit-content(10rem)</code>, or{" "}
				<code>repeat(3, 1fr)</code>. <code>calc()</code> is not allowed.
			</p>
			<div>
				<button
					type="button"
					className={styles["compact-button"]}
					onClick={() => onChange([])}
				>
					{isTable ? "Return to automatic" : "Remove custom widths"}
				</button>
			</div>
		</ListEditor>
	);
}
