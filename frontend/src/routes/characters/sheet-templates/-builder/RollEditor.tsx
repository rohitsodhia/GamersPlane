import { useRef } from "react";
import { Checkbox } from "#/components/Checkbox";
import { DiceSyntaxHelp } from "#/components/dice/DiceSyntaxHelp";
import { Select } from "#/components/Select";
import type { NodePath } from "../-components/node-path";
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
import type { Layout } from "./paths";
import { TemplateField } from "./TemplateField";
import { useDraft } from "./use-draft";

type RollKey = "roll" | "label_roll";

const MODES = [
	{ id: "new", label: "Start a new roll" },
	{ id: "add", label: "Add to the last roll" },
];

const DEFAULT_SPOT = "default";

// Middle, middle is left out: the icon would cover the text.
const ICON_SPOTS = [
	{ id: "start-start", label: "Left, top" },
	{ id: "start-middle", label: "Left, middle" },
	{ id: "start-end", label: "Left, bottom" },
	{ id: "middle-start", label: "Center, top" },
	{ id: "middle-end", label: "Center, bottom" },
	{ id: "end-start", label: "Right, top" },
	{ id: "end-middle", label: "Right, middle" },
	{ id: "end-end", label: "Right, bottom" },
];

/** A group's default is a spot on its box, so that spot isn't listed twice. */
function iconSpots(isGroup: boolean) {
	return isGroup
		? [
				{ id: DEFAULT_SPOT, label: "Right, middle (default)" },
				...ICON_SPOTS.filter((spot) => spot.id !== "end-middle"),
			]
		: [{ id: DEFAULT_SPOT, label: "After the text (default)" }, ...ICON_SPOTS];
}

function spotId(icon: RollSpec["icon"], isGroup: boolean): string {
	if (icon?.x == null && icon?.y == null) return DEFAULT_SPOT;
	const id = `${icon.x ?? "start"}-${icon.y ?? "middle"}`;
	return isGroup && id === "end-middle" ? DEFAULT_SPOT : id;
}

/** `icon` needs at least one axis, or it means the default. */
function iconValue(spot: string): RollSpec["icon"] {
	if (spot === DEFAULT_SPOT) return undefined;
	const [x, y] = spot.split("-") as [RollIconAnchor, RollIconAnchor];
	if (y === "middle") return { x };
	return x === "start" ? { y } : { x, y };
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
					isGroup={node.type === "group"}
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
	isGroup,
	spec,
	idPrefix,
	namePrefix,
	placeholder,
	onWrite,
}: {
	schema: Layout;
	selection: NodePath;
	rollKey: RollKey;
	isGroup: boolean;
	spec: RollSpec;
	idPrefix: string;
	namePrefix: string;
	placeholder: string | undefined;
	onWrite: (next: RollSpec) => void;
}) {
	const diceRef = useRef<HTMLInputElement>(null);
	const advantage = spec.advantage === true;
	const reason = typeof spec.reason === "string" ? spec.reason : "";
	const diceDraft = useDraft(spec.dice);
	const reasonDraft = useDraft(reason);
	// A refused tick of the advantage box, which holds only for these dice.
	const advantageDraft = useDraft(spec.dice);
	const context = refContext(schema, selection, rollKey);

	const write = (changes: Partial<RollSpec>) => {
		const next = withChanges(spec, changes);
		if (JSON.stringify(next) !== JSON.stringify(spec)) onWrite(next);
	};

	const commitDice = (raw: string) => {
		const dice = raw.trim();
		const error = diceInputError(dice, advantage);
		advantageDraft.accept();
		if (error) {
			diceDraft.reject(raw, error);
			return;
		}
		diceDraft.accept();
		write({ dice });
	};

	const commitReason = (raw: string) => {
		const next = raw.trim();
		const error = reasonError(next);
		if (error) {
			reasonDraft.reject(raw, error);
			return;
		}
		reasonDraft.accept();
		write({ reason: next });
	};

	const setAdvantage = (on: boolean) => {
		// A rejected draft may be fine under the new setting.
		const draft = diceRef.current?.value.trim() ?? spec.dice;
		if (!diceInputError(draft, on)) {
			diceDraft.accept();
			advantageDraft.accept();
			write({ advantage: on, dice: draft });
			return;
		}
		const error = on ? rollTemplateError(spec.dice, true) : null;
		if (error) {
			advantageDraft.reject(spec.dice, error);
			return;
		}
		advantageDraft.accept();
		write({ advantage: on });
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

	const advantageId = `${idPrefix}-advantage`;

	return (
		<div className={styles["roll-fields"]}>
			<TemplateField
				id={`${idPrefix}-dice`}
				name={`${namePrefix}_dice`}
				label="Dice"
				value={diceDraft.value}
				required
				// A value written in the Code tab is checked too: it blocks draft saves.
				error={diceDraft.error ?? rollTemplateError(spec.dice, advantage)}
				warnings={warnings(spec.dice)}
				validate={(raw) => diceInputError(raw.trim(), advantage)}
				onCommit={commitDice}
				inputRef={diceRef}
				getGroups={fieldsWhere((node) => node.type !== "textarea")}
				help={<DiceSyntaxHelp />}
				writeRef={writeRef}
				separator={addSign}
			/>
			<TemplateField
				id={`${idPrefix}-reason`}
				name={`${namePrefix}_reason`}
				label="Reason"
				value={reasonDraft.value}
				placeholder={placeholder}
				error={reasonDraft.error ?? reasonError(reason)}
				warnings={warnings(reason)}
				validate={(raw) => reasonError(raw.trim())}
				onCommit={commitReason}
				getGroups={fieldsWhere((node) => !(node.type === "textarea" && node.richtext))}
				writeRef={writeRef}
			/>
			<div className={styles["roll-option"]}>
				<span className={styles["check-row"]}>
					<Checkbox
						id={advantageId}
						name={`${namePrefix}_advantage`}
						checked={advantage}
						onChange={setAdvantage}
						ariaDescribedBy={advantageDraft.error ? `${advantageId}-error` : undefined}
					/>
					<label htmlFor={advantageId}>Offer advantage and disadvantage</label>
				</span>
				{advantageDraft.error ? (
					<div className="error" role="alert" id={`${advantageId}-error`}>
						{advantageDraft.error}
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
					items={iconSpots(isGroup)}
					getId={(item) => item.id}
					getLabel={(item) => item.label}
					selectedId={spotId(spec.icon, isGroup)}
					onChange={(next) => write({ icon: iconValue(next) })}
				/>
			</div>
		</div>
	);
}

const writeRef = (ref: string) => `\${${ref}}`;

// Without a sign the field's digits run into what precedes it: `1d20` and a 3
// would roll `1d203`.
const addSign = (before: string) => (/[\d%}]\s*$/.test(before) ? "+" : "");
