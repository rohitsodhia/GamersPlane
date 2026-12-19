import clsx from "clsx";
import { useRef, useState } from "react";
import { Button, Dialog, Popover } from "react-aria-components";
import { usePopoverToggle } from "#/lib/use-popover-toggle";
import { STARWARS_DICE, type StarWarsFFGDieType } from "#/queries/dice";
import styles from "./-ffg-dice-pool.module.css";

const LABELS = Object.fromEntries(
	STARWARS_DICE.map((die) => [die.type, die.label]),
) as Record<StarWarsFFGDieType, string>;

// The order the dice are offered in, as in v1's picker.
const ADD_ORDER: StarWarsFFGDieType[] = [
	"ability",
	"proficiency",
	"boost",
	"difficulty",
	"challenge",
	"setback",
	"force",
];

const UPGRADES: Partial<Record<StarWarsFFGDieType, StarWarsFFGDieType>> = {
	ability: "proficiency",
	difficulty: "challenge",
};

function parsePool(value: string): StarWarsFFGDieType[] {
	return value
		.split(",")
		.map((part) => part.trim())
		.filter((part): part is StarWarsFFGDieType => part in LABELS);
}

const poolValue = (dice: StarWarsFFGDieType[]) => dice.join(",");

// RAC's Button doesn't pass `title` through, so the tooltip sits on the face.
function DieFace({ type, title }: { type: StarWarsFFGDieType; title: string }) {
	return (
		<span
			className={clsx(styles["face"], styles[`die-${type}`])}
			title={title}
			aria-hidden="true"
		>
			{LABELS[type][0]}
		</span>
	);
}

// A Star Wars FFG dice pool. The value is the roll string the API reads: full die
// names joined by commas. Clicking a pooled Ability or Difficulty upgrades it;
// any other die is removed.
export function FfgDicePool({
	id,
	value,
	onChange,
	invalid,
}: {
	id: string;
	value: string;
	onChange: (next: string) => void;
	invalid: boolean;
}) {
	const [open, setOpen] = useState(false);
	const addRef = useRef<HTMLButtonElement>(null);
	const toggle = usePopoverToggle(open, setOpen);
	const pool = parsePool(value);

	const clickPooled = (index: number) => {
		const upgrade = UPGRADES[pool[index]];
		onChange(
			poolValue(
				upgrade
					? pool.map((die, at) => (at === index ? upgrade : die))
					: pool.filter((_, at) => at !== index),
			),
		);
	};

	return (
		<div className={styles["root"]}>
			<fieldset
				id={id}
				aria-label="Dice pool"
				className={clsx(styles["pool"], invalid && "field-invalid")}
			>
				<div className={styles["pool-dice"]}>
					{pool.length === 0 && (
						<span className={styles["empty"]}>Add dice with +</span>
					)}
					{pool.map((type, index) => {
						const upgrade = UPGRADES[type];
						const label = upgrade
							? `${LABELS[type]}, click to upgrade to ${LABELS[upgrade]}`
							: `${LABELS[type]}, click to remove`;
						return (
							<Button
								// biome-ignore lint/suspicious/noArrayIndexKey: dice of one type are interchangeable
								key={index}
								className={styles["die"]}
								aria-label={label}
								onPress={() => clickPooled(index)}
							>
								<DieFace type={type} title={label} />
							</Button>
						);
					})}
				</div>
			</fieldset>
			<Button
				ref={addRef}
				className={styles["add"]}
				aria-label="Add a die"
				onPressStart={toggle.onPressStart}
				onPress={() => toggle.onOpenChange(true)}
			>
				+
			</Button>
			{pool.length > 0 && (
				<Button className={styles["clear"]} onPress={() => onChange("")}>
					Clear
				</Button>
			)}
			<Popover
				triggerRef={addRef}
				isOpen={open}
				onOpenChange={setOpen}
				placement="bottom start"
				className={`react-aria-Popover ${styles["popover"]}`}
			>
				<Dialog aria-label="Add dice to the pool" className={styles["choices"]}>
					{ADD_ORDER.map((type) => (
						<Button
							key={type}
							className={styles["die"]}
							aria-label={LABELS[type]}
							onPress={() => onChange(poolValue([...pool, type]))}
						>
							<DieFace type={type} title={LABELS[type]} />
						</Button>
					))}
				</Dialog>
			</Popover>
		</div>
	);
}
