import { type KeyboardEvent, type ReactNode, useEffect, useState } from "react";
import { Checkbox } from "#/components/Checkbox";
import { Select } from "#/components/Select";
import type { SheetElement } from "../-components/types";
import { parseWholeNumber } from "../-components/whole-number";
import styles from "./builder.module.css";
import { ColumnsEditor, widestRowCells } from "./ColumnsEditor";
import {
	complexKeysFor,
	type FieldDescriptor,
	isGridItemList,
	isHeaderCell,
	typeLabel,
	visibleFields,
} from "./descriptors";
import { FormulaEditor, hasFormulaEditor } from "./FormulaEditor";
import { controlIndexes, isComputed, isControl } from "./group-field";
import { ItemsEditor } from "./ItemsEditor";
import { nameError, namesInScope } from "./names";
import { getAt, getNode, type Layout, type NodePath, parentOf, pathKey } from "./paths";
import { hasRollEditor, RollEditor } from "./RollEditor";
import { REQUIRED_EXPLANATION, type RequiredName } from "./required";
import { SyncedInput, SyncedTextarea } from "./SyncedField";
import { formatStyles, parseStyles, stylesProblem } from "./style-text";
import type { OpResult } from "./tree-ops";

const UNSET = "__unset__";
const TARGET_NOTICE_MS = 4000;
const HAS_COLUMNS = new Set(["template_grid", "grid", "repeater"]);

type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

const isSavedName = (field: FieldDescriptor) =>
	field.key === "name" || field.savedName === true;

/** A `grid_row`'s key, which can't repeat within its grid. */
const isRowKey = (node: SheetElement, field: FieldDescriptor) =>
	node.type === "grid_row" && field.key === "key";

function parseText(
	field: FieldDescriptor,
	raw: string,
	taken: ReadonlySet<string> | null,
	owner = "field here",
): Parsed {
	const value = isSavedName(field) ? raw.trim() : raw;
	if (value === "") {
		return field.required
			? { ok: false, error: `${field.label} is required.` }
			: { ok: true, value: undefined };
	}
	const invalid = isSavedName(field) ? nameError(value) : null;
	if (invalid) return { ok: false, error: invalid };
	if (taken?.has(value)) {
		return { ok: false, error: `"${value}" is already used by another ${owner}.` };
	}
	return { ok: true, value };
}

function parseNumber(field: FieldDescriptor, raw: string): Parsed {
	if (raw.trim() === "") {
		return field.required
			? { ok: false, error: `${field.label} is required.` }
			: { ok: true, value: undefined };
	}
	const value = Number(raw);
	if (!Number.isFinite(value)) {
		return { ok: false, error: `${field.label} must be a number.` };
	}
	return { ok: true, value };
}

function parseWholeDefault(raw: string, allowNegative: boolean): Parsed {
	if (raw.trim() === "") return { ok: true, value: undefined };
	const value = parseWholeNumber(raw);
	if (value === undefined || (value < 0 && !allowNegative)) {
		return {
			ok: false,
			error: allowNegative
				? "Default must be a whole number."
				: "Default must be a whole number, 0 or higher.",
		};
	}
	return { ok: true, value };
}

function parseStringList(raw: string): Parsed {
	const lines = raw
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "");
	if (lines.length === 0) return { ok: false, error: "Add at least one option." };
	return { ok: true, value: lines };
}

const fieldDomName = (node: SheetElement, field: FieldDescriptor) =>
	`builder_${node.type.replace(/-/g, "_")}_${field.key}`;

export function Inspector({
	schema,
	selection,
	focusItem,
	required,
	onSetKey,
	onEdit,
	onOpenCode,
	withLists = true,
}: {
	schema: Layout;
	selection: NodePath;
	focusItem?: { index: number } | null;
	/** Set when the selection is, or binds, a required field; its name is then fixed. */
	required?: RequiredName | null;
	/** Off when the caller renders `InspectorLists` elsewhere. */
	withLists?: boolean;
	onSetKey: (key: string, value: unknown) => void;
	/** Commits a virtual field's tree op as one history step. */
	onEdit: (run: () => OpResult) => void;
	onOpenCode?: () => void;
}) {
	const node = getNode(schema, selection);
	if (!node) return null;
	return (
		<div className={styles["inspector"]}>
			<p className={styles["inspector-help"]}>
				<a href="/characters/sheet-templates/docs" target="_blank" rel="noopener">
					Template Authoring Guide
				</a>
			</p>
			<InspectorFields
				key={pathKey(selection)}
				schema={schema}
				selection={selection}
				node={node}
				focusItem={focusItem}
				required={required ?? null}
				withLists={withLists}
				onSetKey={onSetKey}
				onEdit={onEdit}
				onOpenCode={onOpenCode}
			/>
		</div>
	);
}

function InspectorFields({
	schema,
	selection,
	node,
	focusItem,
	required,
	withLists,
	onSetKey,
	onEdit,
	onOpenCode,
}: {
	schema: Layout;
	selection: NodePath;
	node: SheetElement;
	focusItem?: { index: number } | null;
	required: RequiredName | null;
	withLists: boolean;
	onSetKey: (key: string, value: unknown) => void;
	onEdit: (run: () => OpResult) => void;
	onOpenCode?: () => void;
}) {
	const [errors, setErrors] = useState<Record<string, string>>({});
	const record = node as unknown as Record<string, unknown>;
	const parentPath = parentOf(selection)?.parentPath;
	const parentNode = parentPath ? getNode(schema, parentPath) : undefined;
	const fields = visibleFields(node, {
		headerCell: isHeaderCell(schema, selection),
		inGroup: parentNode?.type === "group",
	});
	const hasOtherControls =
		parentNode?.type === "group" && controlIndexes(parentNode).length > 1;

	const [targetNotice, setTargetNotice] = useState(false);
	useEffect(() => {
		if (!targetNotice) return;
		const timer = setTimeout(() => setTargetNotice(false), TARGET_NOTICE_MS);
		return () => clearTimeout(timer);
	}, [targetNotice]);

	const apply = (field: FieldDescriptor, parsed: Parsed) => {
		if (!parsed.ok) {
			setErrors((current) => ({ ...current, [field.key]: parsed.error }));
			return;
		}
		setErrors((current) => {
			const { [field.key]: _cleared, ...rest } = current;
			return rest;
		});
		// A default rejected under the old type says nothing about the new one.
		if (field.key === "value_type") {
			setErrors(({ default: _stale, ...rest }) => rest);
		}
		const { virtual } = field;
		if (virtual) {
			const value = parsed.value as string | boolean | undefined;
			onEdit(() => virtual.write(schema, selection, value));
		} else {
			onSetKey(field.key, parsed.value);
		}
	};

	const takenNames = (field: FieldDescriptor) => {
		const ref = parentOf(selection);
		if (!ref) return null;
		const taken = new Set(namesInScope(schema, ref.parentPath, ref.slot));
		const own = field.virtual ? field.virtual.read(node) : record["name"];
		if (typeof own === "string") taken.delete(own);
		return taken;
	};

	const takenRowKeys = () => {
		const siblings = getAt(schema, selection.slice(0, -1));
		const own = selection[selection.length - 1];
		return new Set(
			(Array.isArray(siblings) ? (siblings as SheetElement[]) : []).flatMap(
				(row, index) => (row.type === "grid_row" && index !== own ? [row.key] : []),
			),
		);
	};

	const wholeNumber = node.type === "input" && node.value_type === "int";

	const commitText = (field: FieldDescriptor, raw: string) => {
		let parsed: Parsed;
		if (field.kind === "styles") {
			parsed = parseStyles(raw);
			// Leaving the box as it was must not rewrite or re-judge the stored object.
			if (
				raw === formatStyles(record[field.key]) ||
				(parsed.ok &&
					JSON.stringify(parsed.value) === JSON.stringify(record[field.key]))
			) {
				setErrors(({ [field.key]: _cleared, ...rest }) => rest);
				return;
			}
		} else if (wholeNumber && field.key === "default") {
			parsed = parseWholeDefault(raw, node.allow_negative === true);
		} else if (field.kind === "number") parsed = parseNumber(field, raw);
		else if (field.kind === "stringList") parsed = parseStringList(raw);
		else if (isRowKey(node, field)) {
			parsed = parseText(field, raw, takenRowKeys(), "row");
		} else {
			parsed = parseText(field, raw, isSavedName(field) ? takenNames(field) : null);
		}
		if (parsed.ok && parsed.value !== undefined && field.validate) {
			const error = field.validate(parsed.value as string | number);
			if (error) parsed = { ok: false, error };
		}
		apply(field, parsed);
	};

	const renderField = (field: FieldDescriptor) => {
		const id = `builder-field-${field.key}`;
		const domName = fieldDomName(node, field);
		const value = field.virtual ? field.virtual.read(node) : record[field.key];
		const error =
			errors[field.key] ?? (field.kind === "styles" ? stylesProblem(value) : null);
		const errorId = `${id}-error`;
		if (required && isSavedName(field)) {
			return (
				<div key={field.key} className={styles["field"]}>
					<label id={`${id}-label`} htmlFor={id}>
						{field.label}
					</label>
					<input
						id={id}
						name={domName}
						readOnly
						value={typeof value === "string" ? value : ""}
						aria-describedby={`${id}-note`}
					/>
					<p id={`${id}-note`} className={styles["field-note"]}>
						{REQUIRED_EXPLANATION}
					</p>
				</div>
			);
		}
		const describedBy =
			[error ? errorId : null, isSavedName(field) || field.hint ? `${id}-note` : null]
				.filter(Boolean)
				.join(" ") || undefined;

		let control: ReactNode;
		if (field.kind === "boolean") {
			const checked = typeof value === "boolean" ? value : field.default === true;
			control = (
				<span className={styles["check-row"]}>
					<Checkbox
						id={id}
						name={domName}
						checked={checked}
						onChange={(next) => {
							if (field.key === "attach_label") {
								setTargetNotice(next);
							}
							apply(field, {
								ok: true,
								value: next === (field.default ?? false) ? undefined : next,
							});
						}}
					/>
					<label htmlFor={id}>{field.label}</label>
				</span>
			);
		} else if (field.kind === "enum") {
			const options = (field.options ?? []).map((option) =>
				typeof option === "string" ? { value: option, label: option } : option,
			);
			const fallback =
				!field.required && typeof field.default === "string" ? field.default : null;
			const fallbackOption = options.find((o) => o.value === fallback);
			const items = [
				...(field.required || fallback !== null
					? []
					: [{ id: UNSET, label: "Not set" }]),
				...(fallbackOption
					? [fallbackOption, ...options.filter((o) => o !== fallbackOption)]
					: options
				).map((option) => ({ id: option.value, label: option.label })),
			];
			control = (
				<Select
					id={id}
					name={domName}
					ariaLabelledBy={`${id}-label`}
					items={items}
					getId={(item) => item.id}
					getLabel={(item) => item.label}
					selectedId={
						typeof value === "string"
							? value
							: (fallback ?? (field.required ? options[0]?.value : UNSET))
					}
					onChange={(next) =>
						apply(field, {
							ok: true,
							value: next === UNSET || next === fallback ? undefined : next,
						})
					}
				/>
			);
		} else if (field.kind === "stringList") {
			const lines = Array.isArray(value) ? (value as unknown[]).map(String) : [];
			control = (
				<SyncedTextarea
					id={id}
					name={domName}
					rows={5}
					className={error ? "field-invalid" : undefined}
					value={lines.join("\n")}
					aria-invalid={error ? true : undefined}
					aria-describedby={describedBy}
					onBlur={(e) => commitText(field, e.currentTarget.value)}
				/>
			);
		} else {
			const current =
				field.kind === "styles"
					? formatStyles(value)
					: value === undefined || value === null
						? ""
						: String(value);
			control = (
				<SyncedInput
					id={id}
					name={domName}
					type={field.kind === "number" ? "number" : "text"}
					spellCheck={field.kind === "styles" ? false : undefined}
					step={field.kind === "number" ? "any" : undefined}
					className={error ? "field-invalid" : undefined}
					value={current}
					placeholder={
						field.kind === "styles"
							? "color: red; padding: 0.5rem"
							: field.default === undefined
								? undefined
								: String(field.default)
					}
					aria-invalid={error ? true : undefined}
					aria-describedby={describedBy}
					onBlur={(e) => commitText(field, e.currentTarget.value)}
					onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
						if (e.key === "Enter") {
							e.preventDefault();
							commitText(field, e.currentTarget.value);
						}
					}}
				/>
			);
		}

		return (
			<div
				// Remounting drops rejected text left in the box when the type changes.
				key={field.key === "default" && wholeNumber ? "default_int" : field.key}
				className={styles["field"]}
				data-kind={field.kind}
			>
				{field.kind === "boolean" ? null : (
					<label id={`${id}-label`} htmlFor={id}>
						{field.label}
						{field.kind === "stringList" ? " (one per line)" : ""}
					</label>
				)}
				{control}
				{isSavedName(field) ? (
					<p id={`${id}-note`} className={styles["field-note"]}>
						References to the old name aren't updated yet. Fix them in the Code tab.
					</p>
				) : null}
				{field.hint ? (
					<p id={`${id}-note`} className={styles["field-note"]}>
						{field.hint}
					</p>
				) : null}
				{field.key === "attach_label" && hasOtherControls ? (
					<p role="status" className={styles["field-note"]}>
						{targetNotice && value === true ? "Only this field will be targeted" : null}
					</p>
				) : null}
				{error ? (
					<div className="error" role="alert" id={errorId}>
						{error}
					</div>
				) : null}
			</div>
		);
	};

	// A field with no group has no label to name it after, so its name is not advanced.
	const bareControl =
		(isControl(node) || isComputed(node)) &&
		parentNode !== undefined &&
		parentNode.type !== "group";
	const isAdvanced = (field: FieldDescriptor) =>
		field.advanced === true && !(bareControl && field.key === "name");
	const advancedFields = fields.filter(isAdvanced);

	return (
		<form
			className={styles["inspector-form"]}
			onSubmit={(e) => e.preventDefault()}
			aria-label={`${typeLabel(node)} properties`}
		>
			{hasFormulaEditor(node) ? (
				<FormulaEditor schema={schema} selection={selection} onSetKey={onSetKey} />
			) : null}
			{fields.filter((field) => !isAdvanced(field)).map(renderField)}
			{hasRollEditor(node) ? (
				<RollEditor
					schema={schema}
					selection={selection}
					node={node}
					onSetKey={onSetKey}
				/>
			) : null}
			{advancedFields.length > 0 ? (
				<details
					className={styles["advanced"]}
					open={advancedFields.some((field) => errors[field.key]) || undefined}
				>
					<summary>Advanced</summary>
					<div className={styles["advanced-fields"]}>
						{advancedFields.map(renderField)}
					</div>
				</details>
			) : null}
			{withLists ? (
				<InspectorListEditors
					node={node}
					focusItem={focusItem}
					onSetKey={onSetKey}
					onOpenCode={onOpenCode}
				/>
			) : null}
		</form>
	);
}

function listParts(node: SheetElement) {
	const complex = complexKeysFor(node);
	return {
		items:
			node.type === "template_grid" &&
			isGridItemList(node.items) &&
			!complex.includes("items"),
		columns: HAS_COLUMNS.has(node.type) && !complex.includes("columns"),
		complex,
	};
}

/** Whether the node has list editors or a Code-tab note for a separate lists area. */
export function hasInspectorLists(node: SheetElement): boolean {
	const { items, columns, complex } = listParts(node);
	return items || columns || complex.length > 0;
}

function InspectorListEditors({
	node,
	focusItem,
	onSetKey,
	onOpenCode,
}: {
	node: SheetElement;
	focusItem?: { index: number } | null;
	onSetKey: (key: string, value: unknown) => void;
	onOpenCode?: () => void;
}) {
	const { items, columns, complex } = listParts(node);
	const record = node as unknown as Record<string, unknown>;
	return (
		<>
			{items && node.type === "template_grid" && isGridItemList(node.items) ? (
				<ItemsEditor
					items={node.items}
					focusItem={focusItem}
					onChange={(next) => onSetKey("items", next)}
				/>
			) : null}
			{columns ? (
				<ColumnsEditor
					columns={(record["columns"] as string[] | undefined) ?? []}
					widestRow={widestRowCells(node)}
					onChange={(next) => onSetKey("columns", next.length > 0 ? next : undefined)}
				/>
			) : null}
			{complex.length > 0 ? (
				<p className={styles["complex-note"]}>
					Set in the Code tab: {complex.join(", ")}.{" "}
					{onOpenCode ? (
						<button type="button" className="link-btn" onClick={onOpenCode}>
							Edit in the Code tab
						</button>
					) : null}
				</p>
			) : null}
		</>
	);
}

/** The list editors and Code-tab note, for a pane that lays them out apart from the fields. */
export function InspectorLists({
	schema,
	selection,
	focusItem,
	onSetKey,
	onOpenCode,
}: {
	schema: Layout;
	selection: NodePath;
	focusItem?: { index: number } | null;
	onSetKey: (key: string, value: unknown) => void;
	onOpenCode?: () => void;
}) {
	const node = getNode(schema, selection);
	if (!node) return null;
	return (
		<div className={styles["inspector-lists"]}>
			<InspectorListEditors
				node={node}
				focusItem={focusItem}
				onSetKey={onSetKey}
				onOpenCode={onOpenCode}
			/>
		</div>
	);
}
