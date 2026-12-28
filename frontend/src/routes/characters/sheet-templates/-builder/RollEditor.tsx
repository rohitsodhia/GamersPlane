import { type ReactNode, useEffect, useRef, useState } from "react";
import { Checkbox } from "#/components/Checkbox";
import { DiceSyntaxHelp } from "#/components/dice/DiceSyntaxHelp";
import { Select } from "#/components/Select";
import {
	groupRollReason,
	parseTemplate,
	rollTemplateError,
	TemplateError,
} from "../-components/roll";
import type { RollIconAnchor, RollSpec, SheetElement } from "../-components/types";
import styles from "./builder.module.css";
import { isRollValue } from "./descriptors";
import { availableRefs, type FieldRef, refContext, refProblem } from "./field-refs";
import { InsertFieldMenu } from "./InsertFieldMenu";
import type { Layout, NodePath } from "./paths";
import { SyncedInput } from "./SyncedField";

type RollKey = "roll" | "label_roll";

const MODES = [
	{ id: "new", label: "Start a new roll" },
	{ id: "add", label: "Add to the last roll" },
];

// Middle, middle is left out: the icon would cover the text.
const ICON_SPOTS: { x: RollIconAnchor; y: RollIconAnchor; label: string }[] = [
	{ x: "start", y: "start", label: "Left, top" },
	{ x: "start", y: "middle", label: "Left, middle" },
	{ x: "start", y: "end", label: "Left, bottom" },
	{ x: "middle", y: "start", label: "Center, top" },
	{ x: "middle", y: "end", label: "Center, bottom" },
	{ x: "end", y: "start", label: "Right, top" },
	{ x: "end", y: "middle", label: "Right, middle" },
	{ x: "end", y: "end", label: "Right, bottom" },
];

/** Only the non-default axes, or no `icon` at all. */
function iconValue(x: RollIconAnchor, y: RollIconAnchor): RollSpec["icon"] {
	if (x === "start" && y === "middle") return undefined;
	return {
		...(x === "start" ? {} : { x }),
		...(y === "middle" ? {} : { y }),
	};
}

/** `spec` with `changes` applied and every default dropped; other keys are kept. */
function withChanges(spec: RollSpec, changes: Partial<RollSpec>): RollSpec {
	const next = { ...spec, ...changes };
	if (!next.reason) delete next.reason;
	if (!next.advantage) delete next.advantage;
	if (next.mode === "new") delete next.mode;
	if (next.icon === undefined) delete next.icon;
	return next;
}

function reasonError(reason: string): string | null {
	try {
		parseTemplate(reason);
		return null;
	} catch (err) {
		if (err instanceof TemplateError) return err.message;
		throw err;
	}
}

function diceInputError(dice: string, advantage: boolean): string | null {
	return dice === "" ? "Dice is required." : rollTemplateError(dice, advantage);
}

/** What the renderer uses as the reason when the roll has none. */
function fallbackReason(node: SheetElement): string | undefined {
	if (node.type === "template_grid") return "The row's label";
	if (node.type === "group") return groupRollReason(node.content ?? []) || undefined;
	return (node as { text?: string }).text || undefined;
}

export function hasRollEditor(node: SheetElement): boolean {
	const key = rollKey(node);
	if (!key) return false;
	const value = (node as unknown as Record<string, unknown>)[key];
	return value === undefined || isRollValue(value);
}

function rollKey(node: SheetElement): RollKey | null {
	if (node.type === "template_grid") return "label_roll";
	return node.type === "text" || node.type === "label" || node.type === "group"
		? "roll"
		: null;
}

export function RollEditor({
	schema,
	selection,
	node,
	onSetKey,
}: {
	schema: Layout;
	selection: NodePath;
	node: SheetElement;
	onSetKey: (key: string, value: unknown) => void;
}) {
	const key = rollKey(node);
	if (!key) return null;
	const spec = (node as unknown as Record<string, unknown>)[key];
	const prefix = `builder_${node.type}_${key}`;
	const id = `builder-field-${key}`;
	return (
		<div className={styles["roll-editor"]}>
			<span className={styles["check-row"]}>
				<Checkbox
					id={id}
					name={prefix}
					checked={spec !== undefined}
					onChange={(on) => onSetKey(key, on ? { dice: "1d20" } : undefined)}
				/>
				<label htmlFor={id}>
					{key === "label_roll" ? "Rollable row labels" : "Rollable"}
				</label>
			</span>
			{isRollValue(spec) ? (
				<RollFields
					schema={schema}
					selection={selection}
					rollKey={key}
					spec={spec}
					idPrefix={id}
					namePrefix={prefix}
					placeholder={fallbackReason(node)}
					onWrite={(next) => onSetKey(key, next)}
				/>
			) : null}
		</div>
	);
}

function RollFields({
	schema,
	selection,
	rollKey,
	spec,
	idPrefix,
	namePrefix,
	placeholder,
	onWrite,
}: {
	schema: Layout;
	selection: NodePath;
	rollKey: RollKey;
	spec: RollSpec;
	idPrefix: string;
	namePrefix: string;
	placeholder: string | undefined;
	onWrite: (next: RollSpec) => void;
}) {
	const [errors, setErrors] = useState<{
		dice?: string | null;
		reason?: string | null;
		advantage?: string | null;
	}>({});
	const diceRef = useRef<HTMLInputElement>(null);
	const advantage = spec.advantage === true;
	const reason = typeof spec.reason === "string" ? spec.reason : "";
	const context = refContext(schema, selection, rollKey);

	const write = (changes: Partial<RollSpec>) => {
		const next = withChanges(spec, changes);
		if (JSON.stringify(next) !== JSON.stringify(spec)) onWrite(next);
	};

	const commitDice = (raw: string) => {
		const dice = raw.trim();
		const error = diceInputError(dice, advantage);
		setErrors({ ...errors, dice: error, advantage: null });
		if (!error) write({ dice });
	};

	const commitReason = (raw: string) => {
		const next = raw.trim();
		const error = reasonError(next);
		setErrors({ ...errors, reason: error });
		if (!error) write({ reason: next });
	};

	const setAdvantage = (on: boolean) => {
		// A rejected draft may be fine under the new setting.
		const draft = diceRef.current?.value.trim() ?? spec.dice;
		if (!diceInputError(draft, on)) {
			setErrors({ ...errors, dice: null, advantage: null });
			write({ advantage: on, dice: draft });
			return;
		}
		const error = on ? rollTemplateError(spec.dice, true) : null;
		setErrors({ ...errors, advantage: error });
		if (!error) write({ advantage: on });
	};

	const warnings = (template: string) => {
		try {
			const refs = parseTemplate(template).flatMap((part) =>
				"ref" in part ? [part.ref] : [],
			);
			return [...new Set(refs)].flatMap((ref) => {
				const problem = refProblem(ref, context);
				return problem ? [`\${${ref}} doesn't resolve: ${problem}.`] : [];
			});
		} catch (err) {
			if (err instanceof TemplateError) return [];
			throw err;
		}
	};

	const fieldsWhere = (keep: (node: SheetElement) => boolean) => () =>
		availableRefs(context).map((group) => ({
			...group,
			fields: group.fields.filter((field: Partial<FieldRef>) =>
				field.node ? keep(field.node) : true,
			),
		}));

	const spot = `${spec.icon?.x ?? "start"}-${spec.icon?.y ?? "middle"}`;
	const advantageId = `${idPrefix}-advantage`;

	return (
		<div className={styles["roll-fields"]}>
			<TemplateField
				id={`${idPrefix}-dice`}
				name={`${namePrefix}_dice`}
				label="Dice"
				value={spec.dice}
				required
				// A value written in the Code tab is checked too: it blocks draft saves.
				error={errors.dice ?? rollTemplateError(spec.dice, advantage)}
				warnings={warnings(spec.dice)}
				validate={(raw) => diceInputError(raw.trim(), advantage)}
				onCommit={commitDice}
				inputRef={diceRef}
				getGroups={fieldsWhere((node) => node.type !== "textarea")}
				help={<DiceSyntaxHelp />}
				addsTerms
			/>
			<TemplateField
				id={`${idPrefix}-reason`}
				name={`${namePrefix}_reason`}
				label="Reason"
				value={reason}
				placeholder={placeholder}
				error={errors.reason ?? reasonError(reason)}
				warnings={warnings(reason)}
				validate={(raw) => reasonError(raw.trim())}
				onCommit={commitReason}
				getGroups={fieldsWhere((node) => !(node.type === "textarea" && node.richtext))}
			/>
			<div className={styles["roll-option"]}>
				<span className={styles["check-row"]}>
					<Checkbox
						id={advantageId}
						name={`${namePrefix}_advantage`}
						checked={advantage}
						onChange={setAdvantage}
					/>
					<label htmlFor={advantageId}>Offer advantage and disadvantage</label>
				</span>
				{errors.advantage ? (
					<div className="error" role="alert">
						{errors.advantage}
					</div>
				) : null}
			</div>
			<div className={styles["field"]}>
				<label id={`${idPrefix}-mode-label`} htmlFor={`${idPrefix}-mode`}>
					When rolled
				</label>
				<Select
					id={`${idPrefix}-mode`}
					name={`${namePrefix}_mode`}
					ariaLabelledBy={`${idPrefix}-mode-label`}
					items={MODES}
					getId={(item) => item.id}
					getLabel={(item) => item.label}
					selectedId={spec.mode ?? "new"}
					onChange={(mode) => write({ mode: mode as RollSpec["mode"] })}
				/>
			</div>
			<div className={styles["field"]}>
				<label id={`${idPrefix}-icon-label`} htmlFor={`${idPrefix}-icon`}>
					Icon position
				</label>
				<Select
					id={`${idPrefix}-icon`}
					name={`${namePrefix}_icon`}
					ariaLabelledBy={`${idPrefix}-icon-label`}
					items={ICON_SPOTS}
					getId={(item) => `${item.x}-${item.y}`}
					getLabel={(item) => item.label}
					selectedId={spot}
					onChange={(next) => {
						const [x, y] = next.split("-") as [RollIconAnchor, RollIconAnchor];
						write({ icon: iconValue(x, y) });
					}}
				/>
			</div>
		</div>
	);
}

/** A `${ref}` template input with its "Insert field" menu. */
function TemplateField({
	id,
	name,
	label,
	value,
	placeholder,
	required,
	error,
	warnings,
	validate,
	onCommit,
	inputRef: outerRef,
	getGroups,
	help,
	addsTerms = false,
}: {
	/** A field inserted after a number or another field is added to it with `+`. */
	addsTerms?: boolean;
	id: string;
	name: string;
	label: string;
	value: string;
	placeholder?: string;
	required?: boolean;
	error: string | null;
	warnings: string[];
	validate: (raw: string) => string | null;
	/** Saves `raw`, or shows why it can't be saved. */
	onCommit: (raw: string) => void;
	inputRef?: React.RefObject<HTMLInputElement | null>;
	getGroups: React.ComponentProps<typeof InsertFieldMenu>["getGroups"];
	help?: ReactNode;
}) {
	const ownRef = useRef<HTMLInputElement>(null);
	const inputRef = outerRef ?? ownRef;
	const triggerRef = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	// Counts menu closes, so focus returns to the input once the menu is gone.
	const [closes, setCloses] = useState(0);
	const openRef = useRef(false);
	// From the press on "Insert field" until the menu closes, a value that would
	// be rejected (a half-typed `1d20+`) waits instead of erroring.
	const holdRef = useRef(false);
	const pickedRef = useRef(false);
	const caret = useRef<[number, number] | null>(null);

	useEffect(() => {
		const input = inputRef.current;
		if (closes === 0 || !input) return;
		input.focus();
		if (caret.current) input.setSelectionRange(...caret.current);
	}, [closes, inputRef]);

	const insert = (ref: string) => {
		const input = inputRef.current;
		if (!input) return;
		const current = input.value;
		const [start, end] = caret.current ?? [current.length, current.length];
		const from = Math.min(start, current.length);
		const before = current.slice(0, from);
		// Without a sign the field's digits run into what precedes it: `1d20` and a
		// 3 would roll `1d203`.
		const sign = addsTerms && /[\d%}]\s*$/.test(before) ? "+" : "";
		const token = `${sign}\${${ref}}`;
		input.value = before + token + current.slice(Math.min(end, current.length));
		caret.current = [from + token.length, from + token.length];
		pickedRef.current = true;
		onCommit(input.value);
	};

	const onOpenChange = (next: boolean) => {
		openRef.current = next;
		setOpen(next);
		if (next) return;
		holdRef.current = false;
		if (!pickedRef.current && inputRef.current) onCommit(inputRef.current.value);
		pickedRef.current = false;
		setCloses((count) => count + 1);
	};

	const errorId = `${id}-error`;
	const warningId = `${id}-warning`;
	const describedBy =
		[error ? errorId : null, warnings.length > 0 ? warningId : null]
			.filter(Boolean)
			.join(" ") || undefined;

	return (
		<div className={styles["roll-template"]}>
			<label htmlFor={id}>{label}</label>
			<div className={styles["roll-input-row"]}>
				<SyncedInput
					ref={inputRef}
					id={id}
					name={name}
					type="text"
					value={value}
					placeholder={placeholder}
					required={required}
					autoComplete="off"
					spellCheck={false}
					className={error ? "field-invalid" : undefined}
					aria-invalid={error ? true : undefined}
					aria-describedby={describedBy}
					onBlur={(e) => {
						const input = e.currentTarget;
						caret.current = [
							input.selectionStart ?? input.value.length,
							input.selectionEnd ?? input.value.length,
						];
						const toMenu = holdRef.current || e.relatedTarget === triggerRef.current;
						if (toMenu && validate(input.value)) return;
						onCommit(input.value);
					}}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							onCommit(e.currentTarget.value);
						}
					}}
				/>
				<InsertFieldMenu
					target={label}
					getGroups={getGroups}
					isOpen={open}
					onOpenChange={onOpenChange}
					onPick={insert}
					triggerRef={triggerRef}
					onPressStart={() => {
						holdRef.current = true;
					}}
					onBlur={(e) => {
						// Focus left the button without the menu opening.
						if (openRef.current || e.relatedTarget === inputRef.current) return;
						holdRef.current = false;
						if (inputRef.current) onCommit(inputRef.current.value);
					}}
				/>
				{help}
			</div>
			{warnings.length > 0 ? (
				<div id={warningId} className={styles["field-warning"]}>
					{warnings.map((warning) => (
						<p key={warning}>{warning}</p>
					))}
				</div>
			) : null}
			{error ? (
				<div className="error" role="alert" id={errorId}>
					{error}
				</div>
			) : null}
		</div>
	);
}
