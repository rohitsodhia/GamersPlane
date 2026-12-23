import clsx from "clsx";
import { Fragment, type ReactNode } from "react";
import { targetOutcome } from "#/components/dice/basic-outcome";
import FateDie from "#/components/dice/FateDie";
import { pbtaOutcome } from "#/components/dice/pbta-roll";
import StarWarsFFGDie from "#/components/dice/StarWarsFFGDie";
import { sortDice } from "#/components/dice/sort-dice";
import TorDie from "#/components/dice/TorDie";
import { torOutcomeText } from "#/components/dice/tor-outcome";
import type {
	BasicDiceTerm,
	BasicRollResult,
	DiceSystem,
	FateRollResult,
	FengShuiRollResult,
	PbtaRollResult,
	RollDiceResult,
	StarWarsFFGRollResult,
	TorRollResult,
} from "#/queries/dice";
import styles from "./RollResultDisplay.module.css";

// Compact drops the roll's own padding and size so it reads at the surrounding
// text's size (e.g. under a forum post's roll line, which already shows the dice).
function rollClass(compact: boolean) {
	return clsx(styles["roll"], compact && styles["compact"]);
}

function SuccessMark() {
	return (
		<>
			<span aria-hidden="true">{"\u2713"}</span>
			<span className="visually-hidden"> (success)</span>
		</>
	);
}

function BasicTermValues({ term }: { term: BasicDiceTerm }) {
	const items = term.rolls.map((value, index) => {
		const dropped = term.dropped.includes(index);
		const hit = term.hits.includes(index);
		const replaced = term.rerolled[index] ?? [];
		const chainHits = term.chain_hits?.[index] ?? [];
		// The successes are marked inside the brackets instead of on the whole chain.
		const markedInChain = chainHits.length > 0;
		return (
			<span
				// biome-ignore lint/suspicious/noArrayIndexKey: rolls are positional, not unique
				key={index}
				className={clsx(
					dropped && styles["dropped"],
					hit && !markedInChain && styles["hit"],
				)}
			>
				{replaced.map((old, replacedIndex) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: replaced values are positional
					<span key={replacedIndex}>
						<span className={styles["replaced"]}>{old}</span>
						<span className="visually-hidden"> (rerolled) </span>{" "}
					</span>
				))}
				{Array.isArray(value) ? (
					<>
						{/* Screen readers often skip brackets. */}
						<span className="visually-hidden">exploded: </span>[
						{value.map((link, position) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: chain values are positional
							<Fragment key={position}>
								{position > 0 && ", "}
								{chainHits.includes(position) ? (
									<span className={styles["hit"]}>
										{link}
										<SuccessMark />
									</span>
								) : (
									link
								)}
							</Fragment>
						))}
						]
					</>
				) : (
					value
				)}
				{hit && !markedInChain && <SuccessMark />}
			</span>
		);
	});

	const ordered = sortDice(term).map((index) => items[index]);

	return ordered.reduce<ReactNode[]>((acc, item, index) => {
		if (index > 0) acc.push(", ");
		acc.push(item);
		return acc;
	}, []);
}

function BasicRollDisplay({
	result,
	compact,
}: {
	result: BasicRollResult;
	compact: boolean;
}) {
	const multipleGroups = result.groups.length > 1;

	return (
		<div className={rollClass(compact)}>
			{!compact && (
				<p className={styles["roll-string"]}>
					{result.groups.map((g) => g.expression).join(", ")}
				</p>
			)}
			{result.groups.map((group, groupIndex) => {
				const [first] = group.terms;
				// A lone success term's total is its success count, so show it once.
				const onlySuccesses =
					group.terms.length === 1 &&
					first?.sign === 1 &&
					first.successes != null &&
					group.modifier === 0;
				const outcome =
					group.target != null ? targetOutcome(group.total, group.target) : null;

				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: groups are positional and can repeat
					<p key={groupIndex}>
						{multipleGroups && `${group.expression}: `}
						{group.terms.map((term, termIndex) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: terms are positional, not unique
							<span key={`${term.sides}-${termIndex}`}>
								{(termIndex > 0 || term.sign < 0) && (term.sign < 0 ? "- " : "+ ")}
								{term.advantage && (
									<span className={styles["term-label"]}>d20 {term.advantage} </span>
								)}
								(<BasicTermValues term={term} />)
								{term.successes != null && !onlySuccesses && (
									<span className={styles["term-label"]}>
										{" "}
										= {term.successes} {term.successes === 1 ? "success" : "successes"}
									</span>
								)}
								{termIndex < group.terms.length - 1 && " "}
							</span>
						))}
						{group.modifier !== 0 &&
							(group.modifier < 0
								? ` - ${Math.abs(group.modifier)}`
								: ` + ${group.modifier}`)}
						{onlySuccesses ? (
							<>
								<br />
								Successes ={" "}
							</>
						) : (
							" = "
						)}
						<span className={styles["roll-total"]}>{group.total}</span>
						{outcome && (
							<>
								{" · "}
								<strong className={styles[`outcome-${outcome.color}`]}>
									{outcome.label}
								</strong>
							</>
						)}
					</p>
				);
			})}
		</div>
	);
}

function FateRollDisplay({
	result,
	compact,
}: {
	result: FateRollResult;
	compact: boolean;
}) {
	const sum = result.total - result.modifier;

	return (
		<div className={rollClass(compact)}>
			<div className={styles["dice-row"]}>
				{result.rolls.map((value, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: rolls are positional, not unique
					<FateDie key={index} value={value as -1 | 0 | 1} />
				))}
			</div>
			<p>
				{result.positive} Positive, {result.blank} Blank, {result.negative} Negative -
				Total:{" "}
				{result.modifier !== 0 ? (
					<>
						{sum} ({result.modifier > 0 ? "+" : ""}
						{result.modifier}){" = "}
						<span className={styles["roll-total"]}>{result.total}</span>
					</>
				) : (
					<span className={styles["roll-total"]}>{result.total}</span>
				)}
			</p>
		</div>
	);
}

function FengShuiRollDisplay({
	result,
	compact,
}: {
	result: FengShuiRollResult;
	compact: boolean;
}) {
	return (
		<div className={rollClass(compact)}>
			<div>
				{result.action_value}
				{result.type !== "closed" ? (
					<>
						{" "}
						+ [ {result.positive.join(", ")} ] - [ {result.negative.join(", ")} ]
					</>
				) : (
					<>
						{" "}
						+ {result.positive[0]} - {result.negative[0]}
					</>
				)}
				{result.extra != null && ` + ${result.extra}`}
				{" = "}
				<span className={styles["roll-total"]}>{result.total}</span>
			</div>
		</div>
	);
}

function PbtaRollDisplay({
	result,
	compact,
}: {
	result: PbtaRollResult;
	compact: boolean;
}) {
	const { modifier, total } = result;
	const { label, color } = pbtaOutcome(total, result.advanced);

	return (
		<div className={rollClass(compact)}>
			<div>
				[{" "}
				{result.rolls.map((value, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: rolls are positional, not unique
					<span key={index}>
						{index > 0 && ", "}
						{index === result.dropped_index ? (
							<>
								<span className={styles["dropped"]}>{value}</span>
								<span className="visually-hidden"> (dropped)</span>
							</>
						) : (
							value
						)}
					</span>
				))}{" "}
				]
				{result.advanced && (
					<>
						{" "}
						<span aria-hidden="true">(A)</span>
						<span className="visually-hidden">(advanced move)</span>
					</>
				)}
				{modifier !== 0 && ` ${modifier > 0 ? "+" : "-"} ${Math.abs(modifier)}`}
				{" = "}
				<span className={styles["roll-total"]}>{total}</span>
			</div>
			<p>
				<strong className={styles[`outcome-${color}`]}>{label}</strong>
			</p>
		</div>
	);
}

function StarWarsFFGRollDisplay({
	result,
	compact,
}: {
	result: StarWarsFFGRollResult;
	compact: boolean;
}) {
	const { totals } = result;
	const successTotal = totals.success + totals.triumph;
	const failureTotal = totals.failure + totals.despair;

	const rawParts: string[] = [];
	if (successTotal) rawParts.push(`${successTotal} Success`);
	if (totals.advantage) rawParts.push(`${totals.advantage} Advantage`);
	if (totals.triumph) rawParts.push(`${totals.triumph} Triumph`);
	if (failureTotal) rawParts.push(`${failureTotal} Failure`);
	if (totals.threat) rawParts.push(`${totals.threat} Threat`);
	if (totals.despair) rawParts.push(`${totals.despair} Despair`);
	if (totals.whiteDot)
		rawParts.push(
			`${totals.whiteDot} White Force Point${totals.whiteDot > 1 ? "s" : ""}`,
		);
	if (totals.blackDot)
		rawParts.push(
			`${totals.blackDot} Black Force Point${totals.blackDot > 1 ? "s" : ""}`,
		);

	const netParts: string[] = [];
	if (result.net_success === 0) netParts.push("Failed");
	if (result.net_success !== 0) {
		netParts.push(
			`${Math.abs(result.net_success)} ${result.net_success > 0 ? "Success" : "Failure"}`,
		);
	}
	if (result.net_advantage !== 0) {
		netParts.push(
			`${Math.abs(result.net_advantage)} ${result.net_advantage > 0 ? "Advantage" : "Threat"}`,
		);
	}
	if (totals.triumph) netParts.push(`${totals.triumph} Triumph`);
	if (totals.despair) netParts.push(`${totals.despair} Despair`);

	return (
		<div className={rollClass(compact)}>
			<div className={styles["dice-row"]}>
				{result.rolls.map((roll, index) => (
					<StarWarsFFGDie
						// biome-ignore lint/suspicious/noArrayIndexKey: rolls are positional, not unique
						key={index}
						dieType={roll.die}
						result={roll.result}
					/>
				))}
			</div>
			{rawParts.length > 0 && <p>{rawParts.join(", ")}</p>}
			<p>
				<strong>Result:</strong> {netParts.join(", ")}
			</p>
		</div>
	);
}

function TorRollDisplay({
	result,
	compact,
}: {
	result: TorRollResult;
	compact: boolean;
}) {
	const { headline, details } = torOutcomeText({
		...result,
		face: result.feat_rolls[result.kept_index],
		sixes: result.rolls.filter((value) => value === 6).length,
	});

	return (
		<div className={rollClass(compact)}>
			<div className={styles["tor-pool"]}>
				<div className={styles["tor-feat"]}>
					{result.feat_rolls.map((value, index) => (
						<TorDie
							// biome-ignore lint/suspicious/noArrayIndexKey: rolls are positional, not unique
							key={index}
							dieType="feat"
							value={value}
							ignored={index !== result.kept_index}
							adversary={result.adversary}
						/>
					))}
				</div>
				{result.rolls.map((value, index) => (
					<TorDie
						// biome-ignore lint/suspicious/noArrayIndexKey: rolls are positional, not unique
						key={index}
						dieType="success"
						value={value}
						ignored={result.weary && value <= 3}
						adversary={result.adversary}
					/>
				))}
			</div>
			<p>
				{headline && (
					<strong className={styles["roll-total"]}>
						{headline}
						{details.length > 0 && " · "}
					</strong>
				)}
				{details.join(" · ")}
			</p>
		</div>
	);
}

function RollResultDisplay({
	system,
	result,
	compact = false,
}: {
	system: DiceSystem;
	result: RollDiceResult;
	compact?: boolean;
}) {
	switch (system) {
		case "basic":
			return <BasicRollDisplay result={result as BasicRollResult} compact={compact} />;
		case "fate":
			return <FateRollDisplay result={result as FateRollResult} compact={compact} />;
		case "fengshui":
			return (
				<FengShuiRollDisplay result={result as FengShuiRollResult} compact={compact} />
			);
		case "pbta":
			return <PbtaRollDisplay result={result as PbtaRollResult} compact={compact} />;
		case "starwarsffg":
			return (
				<StarWarsFFGRollDisplay
					result={result as StarWarsFFGRollResult}
					compact={compact}
				/>
			);
		case "tor":
			return <TorRollDisplay result={result as TorRollResult} compact={compact} />;
	}
}

export default RollResultDisplay;
