import clsx from "clsx";
import type { ReactNode } from "react";
import FateDie from "#/components/dice/FateDie";
import StarWarsFFGDie from "#/components/dice/StarWarsFFGDie";
import type {
	BasicDiceTerm,
	BasicRollResult,
	DiceSystem,
	FateRollResult,
	FengShuiRollResult,
	RollDiceResult,
	StarWarsFFGRollResult,
} from "#/queries/dice";
import styles from "./RollResultDisplay.module.css";

// Compact drops the roll's own padding and size so it reads at the surrounding
// text's size (e.g. under a forum post's roll line, which already shows the dice).
function rollClass(compact: boolean) {
	return clsx(styles["roll"], compact && styles["compact"]);
}

function BasicTermValues({ term }: { term: BasicDiceTerm }) {
	const items = term.rolls.map((value, index) => {
		const dropped = term.dropped.includes(index);
		const hit = term.hits.includes(index);
		const replaced = term.rerolled[index] ?? [];
		return (
			<span
				// biome-ignore lint/suspicious/noArrayIndexKey: rolls are positional, not unique
				key={index}
				className={clsx(dropped && styles["dropped"], hit && styles["hit"])}
			>
				{replaced.map((old, replacedIndex) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: replaced values are positional
					<span key={replacedIndex}>
						<span className={styles["replaced"]}>{old}</span>
						<span className="visually-hidden"> (rerolled) </span>{" "}
					</span>
				))}
				{Array.isArray(value)
					? value.map((chainValue, chainIndex) => (
							<span
								// biome-ignore lint/suspicious/noArrayIndexKey: rolls are positional, not unique
								key={chainIndex}
								className={clsx(chainIndex < value.length - 1 && styles["rerolled"])}
							>
								{chainValue}
							</span>
						))
					: value}
				{hit && (
					<>
						<span aria-hidden="true">{"\u2713"}</span>
						<span className="visually-hidden"> (success)</span>
					</>
				)}
			</span>
		);
	});

	return items.reduce<ReactNode[]>((acc, item, index) => {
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
			{result.groups.map((group) => {
				const [first] = group.terms;
				// A lone success term's total is its success count, so show it once.
				const onlySuccesses =
					group.terms.length === 1 &&
					first?.sign === 1 &&
					first.successes != null &&
					group.modifier === 0;

				return (
					<p key={group.expression}>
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
		case "starwarsffg":
			return (
				<StarWarsFFGRollDisplay
					result={result as StarWarsFFGRollResult}
					compact={compact}
				/>
			);
	}
}

export default RollResultDisplay;
