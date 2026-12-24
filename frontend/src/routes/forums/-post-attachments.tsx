import clsx from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import { Checkbox } from "#/components/Checkbox";
import { DiceSyntaxHelp } from "#/components/dice/DiceSyntaxHelp";
import PbtaRollControls from "#/components/dice/PbtaRollControls";
import { pbtaFieldErrors } from "#/components/dice/pbta-roll";
import TorRollControls from "#/components/dice/TorRollControls";
import { torFieldErrors } from "#/components/dice/tor-roll";
import { Select } from "#/components/Select";
import type { DiceSystem, FengShuiRollType } from "#/queries/dice";
import type { DrawableDeck } from "#/queries/forums";
import { MAX_DRAWS_PER_POST, MAX_ROLLS_PER_POST } from "#/queries/posts";
import {
	type AttachmentAccess,
	type Attachments,
	attachmentErrors,
	availableDecks,
	type DrawRow,
	newDrawRow,
	newRollRow,
	type RollRow,
} from "./-attachment-rows";
import { FfgDicePool } from "./-ffg-dice-pool";
import styles from "./-post-attachments.module.css";
import type { RollHighlight } from "./-use-sheet-roll-target";

const SYSTEMS: { value: DiceSystem; label: string; placeholder?: string }[] = [
	{ value: "basic", label: "Basic Dice", placeholder: "2d6+1, d20adv" },
	{ value: "fate", label: "Fate Dice", placeholder: "Number of dice, e.g. 4" },
	{ value: "fengshui", label: "Feng Shui Dice", placeholder: "Action value, e.g. 12" },
	{ value: "pbta", label: "PbtA" },
	{ value: "starwarsffg", label: "Star Wars FFG" },
	{ value: "tor", label: "The One Ring" },
];

const FENGSHUI_ROLL_TYPES: { value: FengShuiRollType; label: string }[] = [
	{ value: "standard", label: "Standard" },
	{ value: "fortune", label: "Fortune" },
	{ value: "closed", label: "Closed" },
];

export function LabelledCheckbox({
	id,
	name,
	label,
	checked,
	onChange,
}: {
	id: string;
	name: string;
	label: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}) {
	return (
		<span className={styles["labelled"]}>
			<Checkbox id={id} name={name} checked={checked} onChange={onChange} />
			<label htmlFor={id}>{label}</label>
		</span>
	);
}

function AddBar<T>({
	label,
	name,
	items,
	getId,
	getLabel,
	selectedId,
	onSelect,
	addLabel,
	disabled,
	onAdd,
}: {
	label: string;
	name: string;
	items: T[];
	getId: (item: T) => string;
	getLabel: (item: T) => string;
	selectedId: string;
	onSelect: (id: string) => void;
	// The button reads "Add"; this is its accessible name.
	addLabel: string;
	disabled: boolean;
	onAdd: () => void;
}) {
	const id = useId();
	return (
		<div className={styles["add-bar"]}>
			<span id={`${id}-label`}>{label}</span>
			<span className={styles["add-controls"]}>
				<Select
					id={id}
					name={name}
					ariaLabelledBy={`${id}-label`}
					items={items}
					getId={getId}
					getLabel={getLabel}
					selectedId={selectedId}
					onChange={onSelect}
				/>
				<button type="button" aria-label={addLabel} disabled={disabled} onClick={onAdd}>
					Add
				</button>
			</span>
		</div>
	);
}

function RollEditor({
	row,
	error,
	pulse,
	onChange,
	onRemove,
}: {
	row: RollRow;
	error: string | undefined;
	// Set while a sheet roll has just landed in this row; the row flashes and, if
	// it's offscreen, scrolls into view.
	pulse: number | null;
	onChange: (patch: Partial<RollRow>) => void;
	onRemove: () => void;
}) {
	const system = SYSTEMS.find((candidate) => candidate.value === row.system);
	// These systems take their dice input in a controls block of their own.
	const hasOwnControls = row.system === "pbta" || row.system === "tor";
	const ref = useRef<HTMLLIElement>(null);
	useEffect(() => {
		if (pulse == null) return;
		const reduceMotion = window.matchMedia?.(
			"(prefers-reduced-motion: reduce)",
		).matches;
		// jsdom has no scrollIntoView. "nearest" leaves a row that's already visible alone.
		ref.current?.scrollIntoView?.({
			block: "nearest",
			behavior: reduceMotion ? "auto" : "smooth",
		});
	}, [pulse]);
	return (
		<li
			ref={ref}
			// Alternating names restart the animation when the same row is hit again.
			className={clsx(
				styles["row"],
				pulse != null && styles[pulse % 2 ? "flash-a" : "flash-b"],
			)}
		>
			<div className={styles["row-main"]}>
				<span className={styles["row-title"]}>{system?.label}</span>
				{hasOwnControls ? null : row.system === "starwarsffg" ? (
					<FfgDicePool
						id={`roll-pool-${row.key}`}
						value={row.roll}
						invalid={!!error}
						onChange={(roll) => onChange({ roll })}
					/>
				) : (
					<input
						type="text"
						name="roll_input"
						aria-label="Roll"
						className={clsx(styles["grow"], error && "field-invalid")}
						placeholder={system?.placeholder}
						value={row.roll}
						onChange={(e) => onChange({ roll: e.target.value })}
					/>
				)}
				{row.system === "basic" && <DiceSyntaxHelp />}
				<button type="button" onClick={onRemove}>
					Remove
				</button>
			</div>
			{row.system === "pbta" && (
				<PbtaRollControls
					value={row}
					onChange={onChange}
					errors={error ? pbtaFieldErrors(row) : {}}
				/>
			)}
			{row.system === "tor" && (
				<TorRollControls
					value={row}
					onChange={onChange}
					errors={error ? torFieldErrors(row) : {}}
				/>
			)}
			<input
				type="text"
				name="roll_reason"
				aria-label="Reason"
				placeholder="Reason (optional)"
				maxLength={100}
				value={row.reason}
				onChange={(e) => onChange({ reason: e.target.value })}
			/>
			<div className={styles["row-options"]}>
				{row.system === "fate" && (
					<label>
						Modifier{" "}
						<input
							type="number"
							name="roll_modifier"
							step={1}
							className={styles["number"]}
							value={row.modifier}
							onChange={(e) => onChange({ modifier: e.target.value })}
						/>
					</label>
				)}
				{row.system === "fengshui" && (
					<span className={styles["labelled"]}>
						<span id={`roll-type-label-${row.key}`}>Roll type</span>
						<Select
							id={`roll-type-${row.key}`}
							name="roll_type"
							ariaLabelledBy={`roll-type-label-${row.key}`}
							items={FENGSHUI_ROLL_TYPES}
							getId={(item) => item.value}
							getLabel={(item) => item.label}
							selectedId={row.rollType}
							onChange={(value) => onChange({ rollType: value as FengShuiRollType })}
						/>
					</span>
				)}
				<LabelledCheckbox
					id={`roll-hide-reason-${row.key}`}
					name="roll_hide_reason"
					label="Hide reason"
					checked={row.hideReason}
					onChange={(checked) => onChange({ hideReason: checked })}
				/>
				<LabelledCheckbox
					id={`roll-hide-dice-${row.key}`}
					name="roll_hide_dice"
					label="Hide dice"
					checked={row.hideDice}
					onChange={(checked) => onChange({ hideDice: checked })}
				/>
				<LabelledCheckbox
					id={`roll-hide-result-${row.key}`}
					name="roll_hide_result"
					label="Hide result"
					checked={row.hideResult}
					onChange={(checked) => onChange({ hideResult: checked })}
				/>
			</div>
			{error && (
				<div className="error" role="alert">
					{error}
				</div>
			)}
		</li>
	);
}

function DrawEditor({
	row,
	deck,
	error,
	onChange,
	onRemove,
}: {
	row: DrawRow;
	// Undefined when the deck has stopped being drawable since the row was added.
	deck: DrawableDeck | undefined;
	error: string | undefined;
	onChange: (patch: Partial<DrawRow>) => void;
	onRemove: () => void;
}) {
	return (
		<li className={styles["row"]}>
			<div className={styles["row-main"]}>
				<span className={clsx(styles["row-title"], styles["grow"])}>
					{deck ? `${deck.label} (${deck.remaining} left)` : "Unavailable deck"}
				</span>
				<input
					type="number"
					name="draw_count"
					aria-label="Cards to draw"
					className={styles["number"]}
					min={1}
					max={deck?.remaining}
					step={1}
					value={row.count}
					onChange={(e) => onChange({ count: e.target.value })}
				/>
				<button type="button" onClick={onRemove}>
					Remove
				</button>
			</div>
			<input
				type="text"
				name="draw_reason"
				aria-label="Reason"
				placeholder="Reason (required)"
				maxLength={100}
				className={clsx(error && !row.reason.trim() && "field-invalid")}
				value={row.reason}
				onChange={(e) => onChange({ reason: e.target.value })}
			/>
			{error && <div className="error">{error}</div>}
		</li>
	);
}

// Rolls and draws a post adds when it's saved. Controlled: `value` is the rows
// and `onChange` gets the whole updated set; the owner clears it after posting.
export function PostAttachmentsEditor({
	value,
	onChange,
	access,
	decks,
	showErrors,
	highlight = null,
}: {
	value: Attachments;
	onChange: (value: Attachments) => void;
	access: AttachmentAccess;
	decks: DrawableDeck[];
	// Row errors stay hidden until a submit has been attempted.
	showErrors: boolean;
	// The roll row a sheet roll just landed in.
	highlight?: RollHighlight | null;
}) {
	const errors = showErrors ? attachmentErrors(value, access, decks) : {};
	const showDraws = access.draws && decks.length > 0;
	const [system, setSystem] = useState<DiceSystem>("basic");
	const [pickedDeckId, setPickedDeckId] = useState<number | null>(null);
	const openDecks = availableDecks(decks, value.draws);
	const nextDeck = openDecks.find((deck) => deck.id === pickedDeckId) ?? openDecks[0];

	const updateRoll = (key: string, patch: Partial<RollRow>) =>
		onChange({
			...value,
			rolls: value.rolls.map((row) => (row.key === key ? { ...row, ...patch } : row)),
		});
	const updateDraw = (key: string, patch: Partial<DrawRow>) =>
		onChange({
			...value,
			draws: value.draws.map((row) => (row.key === key ? { ...row, ...patch } : row)),
		});

	return (
		<div className={styles["attachments"]}>
			{access.rolls && (
				<section>
					<h3 className="section-title">Rolls</h3>
					<AddBar
						label="Add new roll:"
						name="new_roll_system"
						items={SYSTEMS}
						getId={(item) => item.value}
						getLabel={(item) => item.label}
						selectedId={system}
						onSelect={(id) => setSystem(id as DiceSystem)}
						addLabel="Add roll"
						disabled={value.rolls.length >= MAX_ROLLS_PER_POST}
						onAdd={() =>
							onChange({ ...value, rolls: [...value.rolls, newRollRow(system)] })
						}
					/>
					{value.rolls.length > 0 && (
						<ul className={styles["rows"]}>
							{value.rolls.map((row) => (
								<RollEditor
									key={row.key}
									row={row}
									error={errors[row.key]}
									pulse={highlight?.key === row.key ? highlight.pulse : null}
									onChange={(patch) => updateRoll(row.key, patch)}
									onRemove={() =>
										onChange({
											...value,
											rolls: value.rolls.filter((other) => other.key !== row.key),
										})
									}
								/>
							))}
						</ul>
					)}
				</section>
			)}
			{showDraws && (
				<section>
					<h3 className="section-title">Draws</h3>
					{nextDeck && (
						<AddBar
							label="Add new draw:"
							name="new_draw_deck"
							items={openDecks}
							getId={(deck) => String(deck.id)}
							getLabel={(deck) => deck.label}
							selectedId={String(nextDeck.id)}
							onSelect={(id) => setPickedDeckId(Number(id))}
							addLabel="Add draw"
							disabled={value.draws.length >= MAX_DRAWS_PER_POST}
							onAdd={() =>
								onChange({
									...value,
									draws: [...value.draws, newDrawRow(nextDeck.id)],
								})
							}
						/>
					)}
					{value.draws.length > 0 && (
						<ul className={styles["rows"]}>
							{value.draws.map((row) => (
								<DrawEditor
									key={row.key}
									row={row}
									deck={decks.find((deck) => deck.id === row.deckId)}
									error={errors[row.key]}
									onChange={(patch) => updateDraw(row.key, patch)}
									onRemove={() =>
										onChange({
											...value,
											draws: value.draws.filter((other) => other.key !== row.key),
										})
									}
								/>
							))}
						</ul>
					)}
				</section>
			)}
		</div>
	);
}
