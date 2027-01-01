import type { SystemList } from "#/queries/autocomplete";
import { autoTable } from "../-components/auto-columns";
import type { NodePath } from "../-components/node-path";
import type { SheetElement } from "../-components/types";
import styles from "./builder.module.css";
import { ColumnsEditor, widestRowCells } from "./ColumnsEditor";
import {
	ConditionalStylesEditor,
	hasConditionalStylesEditor,
} from "./ConditionalStylesEditor";
import {
	complexKeysFor,
	type FieldDescriptor,
	isGridItemList,
	isHeaderCell,
	isInTable,
	typeLabel,
	visibleFields,
} from "./descriptors";
import { FormulaEditor, hasFormulaEditor } from "./FormulaEditor";
import { controlIndexes, isComputed, isControl } from "./group-field";
import {
	BooleanField,
	EnumField,
	RequiredNameField,
	TextField,
} from "./InspectorField";
import { ItemsEditor } from "./ItemsEditor";
import { flowAt, getNode, type Layout, parentOf } from "./paths";
import { hasRollEditor, RollEditor } from "./RollEditor";
import type { RequiredName } from "./required";
import type { OpResult } from "./tree-ops";

const HAS_COLUMNS = new Set(["template_grid", "grid", "repeater"]);

/**
 * The selected node's fields. Their drafts belong to that node, so a caller that
 * changes `selection` must remount this.
 */
export function Inspector({
	schema,
	selection,
	required,
	systemLists,
	onSetKey,
	onEdit,
}: {
	schema: Layout;
	selection: NodePath;
	/** Undefined while they're loading, or if they couldn't be. */
	systemLists?: readonly SystemList[];
	/** Set when the selection is, or binds, a required field; its name is then fixed. */
	required?: RequiredName | null;
	onSetKey: (key: string, value: unknown) => void;
	/** Commits a virtual field's tree op as one history step. */
	onEdit: (run: () => OpResult) => void;
}) {
	const node = getNode(schema, selection);
	if (!node) return null;
	const parentPath = parentOf(selection)?.parentPath;
	const parentNode = parentPath ? getNode(schema, parentPath) : undefined;
	const context = {
		headerCell: isHeaderCell(schema, selection),
		inGroup: parentNode?.type === "group",
		inTable: isInTable(schema, selection),
		inRow: flowAt(schema, selection) === "row",
		inColumn: flowAt(schema, selection) === "column",
		systemLists,
	};
	const fields = visibleFields(node, context);
	const hasOtherControls =
		parentNode?.type === "group" && controlIndexes(parentNode).length > 1;

	const renderField = (field: FieldDescriptor) => {
		const key = `${field.key}:${field.draftScope?.(node) ?? ""}`;
		const onWrite = (value: unknown) => {
			const { virtual } = field;
			if (virtual) {
				onEdit(() =>
					virtual.write(schema, selection, value as string | boolean | undefined),
				);
			} else {
				onSetKey(field.key, value);
			}
		};
		if (required && field.savedName) {
			return <RequiredNameField key={key} field={field} node={node} />;
		}
		if (field.kind === "boolean") {
			return (
				<BooleanField
					key={key}
					field={field}
					node={node}
					onWrite={onWrite}
					hasOtherControls={hasOtherControls}
				/>
			);
		}
		if (field.kind === "enum") {
			const resolved = {
				...field,
				options: field.dynamicOptions?.(node, context) ?? field.options,
				default: field.dynamicDefault?.(node, context) ?? field.default,
			};
			return <EnumField key={key} field={resolved} node={node} onWrite={onWrite} />;
		}
		return (
			<TextField
				key={key}
				field={field}
				node={node}
				schema={schema}
				selection={selection}
				onWrite={onWrite}
			/>
		);
	};

	// A field with no group has no label to name it after, so its name is not advanced.
	const bareControl =
		(isControl(node) || isComputed(node)) &&
		parentNode !== undefined &&
		parentNode.type !== "group";
	const isAdvanced = (field: FieldDescriptor) =>
		field.advanced === true && !(bareControl && field.savedName);
	const advancedFields = fields.filter(isAdvanced);

	return (
		<div className={styles["inspector"]}>
			<p className={styles["inspector-help"]}>
				<a href="/characters/sheet-templates/docs" target="_blank" rel="noopener">
					Template Authoring Guide
				</a>
			</p>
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
				{hasConditionalStylesEditor(node) ? (
					<ConditionalStylesEditor
						schema={schema}
						selection={selection}
						node={node}
						onSetKey={onSetKey}
					/>
				) : null}
				{advancedFields.length > 0 ? (
					<details className={styles["advanced"]}>
						<summary>Advanced</summary>
						<div className={styles["advanced-fields"]}>
							{advancedFields.map(renderField)}
						</div>
					</details>
				) : null}
			</form>
		</div>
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

/** Whether the node has list editors or a Code-tab note for the lists area. */
export function hasInspectorLists(node: SheetElement): boolean {
	const { items, columns, complex } = listParts(node);
	return items || columns || complex.length > 0;
}

/**
 * The selected node's list editors and Code-tab note. As with `Inspector`, a
 * change of `selection` must remount this.
 */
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
	const { items, columns, complex } = listParts(node);
	const record = node as unknown as Record<string, unknown>;
	return (
		<div className={styles["inspector-lists"]}>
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
					automatic={autoTable(node).columns.map((column) => column.custom)}
					isTable={node.type !== "repeater" || node.row_layout === "table"}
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
		</div>
	);
}
