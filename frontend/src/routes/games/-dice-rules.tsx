import clsx from "clsx";
import { type MouseEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionsMenu } from "#/components/ActionsMenu";
import { Checkbox } from "#/components/Checkbox";
import {
	addPreset,
	type DiceRuleDraft,
	type DiceRulePreset,
	draftError,
	draftToRule,
	emptyDraft,
	sampleValue,
} from "#/components/dice/dice-rule-draft";
import {
	dieEffects,
	dieSides,
	isValidFace,
	MAX_DICE_RULES,
	normalizeFace,
	type RuleColor,
} from "#/components/dice/dice-rules";
import { RuledDie } from "#/components/dice/RollResultDisplay";
import { Select } from "#/components/Select";
import presets from "#/data/dice-presets.json";
import styles from "./-dice-rules.module.css";
import sectionStyles from "./-form-section.module.css";

const COLORS: { id: RuleColor | "none"; label: string }[] = [
	{ id: "none", label: "None" },
	{ id: "success", label: "Green" },
	{ id: "fail", label: "Red" },
	{ id: "info", label: "Blue" },
];

const TEXT_FIELDS = [
	{ key: "die", name: "die", label: "Die", placeholder: "d20" },
	{ key: "face", name: "face", label: "Face", placeholder: "20" },
	{ key: "reason", name: "reason", label: "Reason", placeholder: "Any" },
	{ key: "appendText", name: "append_text", label: "Append text" },
	{ key: "replaceText", name: "replace_text", label: "Replace text" },
] as const;

const FLAGS = [
	{ key: "bold", name: "bold", label: "Bold" },
	{ key: "underline", name: "underline", label: "Underline" },
	{ key: "invert", name: "invert", label: "Invert" },
	{ key: "hideTotal", name: "hide_total", label: "Hide total" },
] as const;

function Sample({ draft }: { draft: DiceRuleDraft }) {
	const sides = dieSides(draft.die);
	if (sides === null || !isValidFace(draft.face)) {
		return <span className="explanation">–</span>;
	}
	const rule = { ...draftToRule(draft), face: normalizeFace(draft.face.trim()) };
	const value = sampleValue(rule.face);
	const effects = dieEffects([{ ...rule, reason: null }], sides, value, null);
	return <RuledDie value={value} effects={effects} />;
}

function RuleRow({
	draft,
	number,
	count,
	showError,
	onChange,
	onMove,
	onRemove,
}: {
	draft: DiceRuleDraft;
	number: number;
	count: number;
	showError: boolean;
	onChange: (changes: Partial<DiceRuleDraft>) => void;
	onMove: (offset: -1 | 1) => void;
	onRemove: () => void;
}) {
	const [touched, setTouched] = useState(false);
	const upButton = useRef<HTMLButtonElement>(null);
	const downButton = useRef<HTMLButtonElement>(null);

	function move(e: MouseEvent<HTMLButtonElement>, offset: -1 | 1) {
		const pressed = e.currentTarget;
		flushSync(() => onMove(offset));
		// Reordering the DOM can drop focus, and a button at an end is now disabled.
		const other = offset === -1 ? downButton : upButton;
		(pressed.disabled ? other.current : pressed)?.focus();
	}

	const error = (touched || showError) && draftError(draft);
	const id = (name: string) => `dice-rule-${draft.key}-${name}`;
	const domName = (name: string) => `dice_rule_${number}_${name}`;

	return (
		<li>
			<fieldset
				className={styles["rule"]}
				onBlur={(e) => {
					const next = e.relatedTarget;
					// A Select's options are portalled outside the row.
					if (
						next &&
						(e.currentTarget.contains(next) || next.closest(".react-aria-Popover"))
					)
						return;
					setTouched(true);
				}}
			>
				<legend className="visually-hidden">Rule {number}</legend>
				<div className={styles["fields"]}>
					{TEXT_FIELDS.map((field) => (
						<div key={field.key} className={styles[`field-${field.name}`]}>
							<label htmlFor={id(field.name)}>{field.label}</label>
							<input
								id={id(field.name)}
								name={domName(field.name)}
								type="text"
								autoComplete="off"
								placeholder={"placeholder" in field ? field.placeholder : undefined}
								value={draft[field.key]}
								onChange={(e) => onChange({ [field.key]: e.target.value })}
							/>
						</div>
					))}
					<div>
						<label id={id("color-label")} htmlFor={id("color")}>
							Color
						</label>
						<Select
							id={id("color")}
							ariaLabelledBy={id("color-label")}
							name={domName("color")}
							items={COLORS}
							getId={(color) => color.id}
							getLabel={(color) => color.label}
							selectedId={draft.color || "none"}
							onChange={(color) =>
								onChange({
									color: color === "none" ? "" : (color as RuleColor),
								})
							}
						/>
					</div>
				</div>
				<div className={styles["flags"]}>
					{FLAGS.map((flag) => (
						<span key={flag.key} className={styles["flag"]}>
							<Checkbox
								id={id(flag.name)}
								name={domName(flag.name)}
								checked={draft[flag.key]}
								onChange={(checked) => onChange({ [flag.key]: checked })}
							/>
							<label htmlFor={id(flag.name)}>{flag.label}</label>
						</span>
					))}
				</div>
				<div className={styles["footer"]}>
					<p className={styles["sample"]}>
						Sample: <Sample draft={draft} />
						{draft.hideTotal && <span className="explanation"> (total hidden)</span>}
					</p>
					<div className={styles["row-actions"]}>
						<button
							ref={upButton}
							type="button"
							disabled={number === 1}
							onClick={(e) => move(e, -1)}
						>
							Move up<span className="visually-hidden"> rule {number}</span>
						</button>
						<button
							ref={downButton}
							type="button"
							disabled={number === count}
							onClick={(e) => move(e, 1)}
						>
							Move down<span className="visually-hidden"> rule {number}</span>
						</button>
						<button type="button" onClick={onRemove}>
							Remove<span className="visually-hidden"> rule {number}</span>
						</button>
					</div>
				</div>
				{error && (
					<div className="error" role="alert">
						{error}
					</div>
				)}
			</fieldset>
		</li>
	);
}

export function DiceRules({
	rules,
	onChange,
	open,
	onOpenChange,
	showErrors,
}: {
	rules: DiceRuleDraft[];
	onChange: (rules: DiceRuleDraft[]) => void;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Set once a save has been refused, to show every row's problem. */
	showErrors: boolean;
}) {
	const [limitMessage, setLimitMessage] = useState<string | null>(null);
	const [announcement, setAnnouncement] = useState({ id: 0, text: "" });

	function change(next: DiceRuleDraft[]) {
		setLimitMessage(null);
		onChange(next);
	}

	function move(index: number, offset: -1 | 1) {
		const to = index + offset;
		const next = [...rules];
		next.splice(to, 0, ...next.splice(index, 1));
		change(next);
		setAnnouncement(({ id }) => ({
			id: id + 1,
			text: `Rule moved to position ${to + 1} of ${rules.length}`,
		}));
	}

	function add(preset: DiceRulePreset) {
		const next = addPreset(rules, preset);
		if (next) change(next);
		else
			setLimitMessage(
				`Adding "${preset.name}" would go over the limit of ${MAX_DICE_RULES} rules.`,
			);
	}

	return (
		<details
			className={clsx(sectionStyles["section"], styles["dice-rules"])}
			open={open}
			onToggle={(e) => onOpenChange(e.currentTarget.open)}
		>
			<summary>Dice rules</summary>
			<div className={styles["content"]}>
				<p className="explanation">
					Style the dice in this game's basic rolls. Die is d2 to d1000, or d%. Face is
					the number rolled: 20, &gt;=5, &gt;5, &lt;=3, &lt;3, or a range such as 4-6. A
					reason limits a rule to rolls whose reason contains it. When rules overlap,
					the one lower in the list wins for color and text.
				</p>

				{rules.length > 0 && (
					<ul className={styles["rules"]}>
						{rules.map((rule, index) => (
							<RuleRow
								key={rule.key}
								draft={rule}
								number={index + 1}
								count={rules.length}
								showError={showErrors}
								onChange={(changes) =>
									change(
										rules.map((other) =>
											other.key === rule.key ? { ...other, ...changes } : other,
										),
									)
								}
								onMove={(offset) => move(index, offset)}
								onRemove={() => change(rules.filter((other) => other.key !== rule.key))}
							/>
						))}
					</ul>
				)}
				<output aria-live="polite" className="visually-hidden">
					{/* Keyed so that the same text twice in a row is still announced. */}
					<span key={announcement.id}>{announcement.text}</span>
				</output>

				<div className={styles["actions"]}>
					<button
						type="button"
						onClick={() => {
							if (rules.length < MAX_DICE_RULES) change([...rules, emptyDraft()]);
							else setLimitMessage(`A game can have at most ${MAX_DICE_RULES} rules.`);
						}}
					>
						Add rule
					</button>
					<ActionsMenu
						label="Add preset"
						icon={
							<>
								Add preset <span aria-hidden="true">▼</span>
							</>
						}
						triggerClassName={styles["preset-trigger"]}
						actions={presets.map((preset) => ({
							label: preset.name,
							onAction: () => add(preset),
						}))}
					/>
				</div>
				{limitMessage && (
					<div className="error" role="alert">
						{limitMessage}
					</div>
				)}
			</div>
		</details>
	);
}
