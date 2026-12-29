import { type ReactNode, useEffect, useState } from "react";
import { Checkbox } from "#/components/Checkbox";
import { Select } from "#/components/Select";
import type { NodePath } from "../-components/node-path";
import type { SheetElement } from "../-components/types";
import styles from "./builder.module.css";
import type { FieldDescriptor, Parsed } from "./descriptors";
import type { Layout } from "./paths";
import { REQUIRED_EXPLANATION } from "./required";
import { SyncedInput, SyncedTextarea } from "./SyncedField";
import { formatStyles, parseStyles, stylesProblem } from "./style-text";
import { useDraft } from "./use-draft";

const UNSET = "__unset__";
const TARGET_NOTICE_MS = 4000;

export interface FieldProps {
	field: FieldDescriptor;
	node: SheetElement;
	schema: Layout;
	selection: NodePath;
	/** Writes a parsed value; `undefined` drops the key. */
	onWrite: (value: unknown) => void;
}

const idOf = (field: FieldDescriptor) => `builder-field-${field.key}`;

const domNameOf = (node: SheetElement, field: FieldDescriptor) =>
	`builder_${node.type.replace(/-/g, "_")}_${field.key}`;

const readValue = (node: SheetElement, field: FieldDescriptor) =>
	field.virtual
		? field.virtual.read(node)
		: (node as unknown as Record<string, unknown>)[field.key];

/** The label, notes, and error around a control, which `children` renders. */
function FieldShell({
	field,
	error = null,
	note = field.savedName
		? "References to the old name aren't updated yet. Fix them in the Code tab."
		: field.hint,
	children,
}: {
	field: FieldDescriptor;
	error?: string | null;
	note?: string;
	/** Gets the ids that describe the control. */
	children: (describedBy: string | undefined) => ReactNode;
}) {
	const id = idOf(field);
	const describedBy =
		[error ? `${id}-error` : null, note ? `${id}-note` : null]
			.filter(Boolean)
			.join(" ") || undefined;
	return (
		<div className={styles["field"]} data-kind={field.kind}>
			{field.kind === "boolean" ? null : (
				<label id={`${id}-label`} htmlFor={id}>
					{field.label}
					{field.kind === "stringList" ? " (one per line)" : ""}
				</label>
			)}
			{children(describedBy)}
			{note ? (
				<p id={`${id}-note`} className={styles["field-note"]}>
					{note}
				</p>
			) : null}
			{error ? (
				<div className="error" role="alert" id={`${id}-error`}>
					{error}
				</div>
			) : null}
		</div>
	);
}

/** A required field's saved name, which can't change. */
export function RequiredNameField({ field, node }: Pick<FieldProps, "field" | "node">) {
	const value = readValue(node, field);
	return (
		<FieldShell field={field} note={REQUIRED_EXPLANATION}>
			{(describedBy) => (
				<input
					id={idOf(field)}
					name={domNameOf(node, field)}
					readOnly
					value={typeof value === "string" ? value : ""}
					aria-describedby={describedBy}
				/>
			)}
		</FieldShell>
	);
}

export function BooleanField({
	field,
	node,
	onWrite,
	hasOtherControls,
}: Pick<FieldProps, "field" | "node" | "onWrite"> & {
	hasOtherControls: boolean;
}) {
	const value = readValue(node, field);
	const [ticked, setTicked] = useState(false);
	useEffect(() => {
		if (!ticked) return;
		const timer = setTimeout(() => setTicked(false), TARGET_NOTICE_MS);
		return () => clearTimeout(timer);
	}, [ticked]);

	return (
		<FieldShell field={field}>
			{(describedBy) => (
				<>
					<span className={styles["check-row"]}>
						<Checkbox
							id={idOf(field)}
							name={domNameOf(node, field)}
							ariaDescribedBy={describedBy}
							checked={typeof value === "boolean" ? value : field.default === true}
							onChange={(next) => {
								setTicked(next);
								onWrite(next === (field.default ?? false) ? undefined : next);
							}}
						/>
						<label htmlFor={idOf(field)}>{field.label}</label>
					</span>
					{field.tickedNotice && hasOtherControls ? (
						<p role="status" className={styles["field-note"]}>
							{ticked && value === true ? field.tickedNotice : null}
						</p>
					) : null}
				</>
			)}
		</FieldShell>
	);
}

export function EnumField({
	field,
	node,
	onWrite,
}: Pick<FieldProps, "field" | "node" | "onWrite">) {
	const value = readValue(node, field);
	const options = (field.options ?? []).map((option) =>
		typeof option === "string" ? { value: option, label: option } : option,
	);
	const fallback =
		!field.required && typeof field.default === "string" ? field.default : null;
	const fallbackOption = options.find((o) => o.value === fallback);
	const items = [
		...(field.required || fallback !== null
			? []
			: [{ value: UNSET, label: "Not set" }]),
		...(fallbackOption
			? [fallbackOption, ...options.filter((o) => o !== fallbackOption)]
			: options),
	];

	return (
		<FieldShell field={field}>
			{(describedBy) => (
				<Select
					id={idOf(field)}
					name={domNameOf(node, field)}
					ariaLabelledBy={`${idOf(field)}-label`}
					ariaDescribedBy={describedBy}
					items={items}
					getId={(item) => item.value}
					getLabel={(item) => item.label}
					selectedId={
						typeof value === "string"
							? value
							: (fallback ?? (field.required ? options[0]?.value : UNSET))
					}
					onChange={(next) =>
						onWrite(next === UNSET || next === fallback ? undefined : next)
					}
				/>
			)}
		</FieldShell>
	);
}

/** The stored value as the text a box shows. */
function textOf(field: FieldDescriptor, value: unknown): string {
	if (field.kind === "styles") return formatStyles(value);
	if (field.kind === "stringList") {
		return Array.isArray(value) ? value.map(String).join("\n") : "";
	}
	return value === undefined || value === null ? "" : String(value);
}

function parseField(field: FieldDescriptor, raw: string, node: SheetElement): Parsed {
	if (field.parse) return field.parse(raw, node);
	if (field.kind === "styles") return parseStyles(raw);
	if (field.kind === "stringList") {
		const lines = raw
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== "");
		return lines.length > 0
			? { ok: true, value: lines }
			: { ok: false, error: "Add at least one option." };
	}
	const isNumber = field.kind === "number";
	const value = isNumber || field.savedName ? raw.trim() : raw;
	if (value === "") {
		return field.required
			? { ok: false, error: `${field.label} is required.` }
			: { ok: true, value: undefined };
	}
	if (!isNumber) return { ok: true, value };
	return Number.isFinite(Number(value))
		? { ok: true, value: Number(value) }
		: { ok: false, error: `${field.label} must be a number.` };
}

/** A typed value: a line of text, a number, styles, or one option per line. */
export function TextField({ field, node, schema, selection, onWrite }: FieldProps) {
	const value = readValue(node, field);
	const stored = textOf(field, value);
	const draft = useDraft(stored);
	const error = draft.error ?? (field.kind === "styles" ? stylesProblem(value) : null);

	const commit = (box: HTMLInputElement | HTMLTextAreaElement) => {
		// The browser reports number text it can't parse as "", which would drop
		// the key. Holding "" as the draft also leaves the typed text on screen.
		if (box.validity.badInput) {
			draft.reject("", `${field.label} must be a number.`);
			return;
		}
		const raw = box.value;
		let parsed = parseField(field, raw, node);
		// Leaving styles as they were must not rewrite or re-judge the stored object.
		if (
			field.kind === "styles" &&
			(raw === stored ||
				(parsed.ok && JSON.stringify(parsed.value) === JSON.stringify(value)))
		) {
			draft.accept();
			return;
		}
		if (parsed.ok && parsed.value !== undefined && field.validate) {
			const invalid = field.validate(
				parsed.value as string | number,
				schema,
				selection,
			);
			if (invalid) parsed = { ok: false, error: invalid };
		}
		if (!parsed.ok) {
			draft.reject(raw, parsed.error);
			return;
		}
		draft.accept();
		onWrite(parsed.value);
	};

	return (
		<FieldShell field={field} error={error}>
			{(describedBy) => {
				const props = {
					id: idOf(field),
					name: domNameOf(node, field),
					className: error ? "field-invalid" : undefined,
					value: draft.value,
					"aria-invalid": error ? true : undefined,
					"aria-describedby": describedBy,
				};
				if (field.kind === "stringList") {
					return (
						<SyncedTextarea
							{...props}
							rows={5}
							onBlur={(e) => commit(e.currentTarget)}
						/>
					);
				}
				return (
					<SyncedInput
						{...props}
						type={field.kind === "number" ? "number" : "text"}
						spellCheck={field.kind === "styles" ? false : undefined}
						step={field.kind === "number" ? "any" : undefined}
						placeholder={
							field.kind === "styles"
								? "color: red; padding: 0.5rem"
								: field.default === undefined
									? undefined
									: String(field.default)
						}
						onBlur={(e) => commit(e.currentTarget)}
						onKeyDown={(e) => {
							if (e.key !== "Enter") return;
							e.preventDefault();
							commit(e.currentTarget);
						}}
					/>
				);
			}}
		</FieldShell>
	);
}
