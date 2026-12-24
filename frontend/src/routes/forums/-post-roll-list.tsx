import clsx from "clsx";
import type { DiceRule } from "#/components/dice/dice-rules";
import RollResultDisplay from "#/components/dice/RollResultDisplay";
import type { PostRoll } from "#/queries/posts";
import styles from "./-post-roll-list.module.css";
import {
	hiddenTag,
	rollDisplay,
	rollParens,
	SYSTEM_LABELS,
	summaryLines,
} from "./-post-rolls";

function RollItem({ roll, diceRules }: { roll: PostRoll; diceRules?: DiceRule[] }) {
	const display = rollDisplay(roll);
	const { hiddenFromOthers } = display;
	const tag = hiddenTag(hiddenFromOthers);
	const parens = rollParens(roll);
	const reasonText = display.reasonWithheld ? "Secret roll" : roll.reason;

	return (
		<li className={clsx(styles["roll"], styles[`roll-${roll.type}`])}>
			<div>
				{tag && <span className={styles["hidden-tag"]}>[{tag}] </span>}
				{reasonText && (
					<span className={clsx(hiddenFromOthers.reason && styles["hidden-part"])}>
						{reasonText}
					</span>
				)}
				{reasonText && parens && " – "}
				{parens && (
					<span className={clsx(hiddenFromOthers.dice && styles["hidden-part"])}>
						({parens})
					</span>
				)}
				<span className={styles["system"]}>
					{(reasonText || parens) && " · "}
					{SYSTEM_LABELS[roll.type]}
				</span>
			</div>
			<div className={styles["result"]}>
				{roll.result && (
					// Hidden dice also hide the faces shown here; others only see the total.
					<div
						className={clsx(
							(hiddenFromOthers.result || hiddenFromOthers.dice) &&
								styles["hidden-part"],
						)}
					>
						<RollResultDisplay
							system={roll.type}
							result={roll.result}
							compact
							rules={diceRules}
							reason={roll.reason}
						/>
					</div>
				)}
				{display.summaryOnly &&
					roll.summary &&
					summaryLines(roll.summary).map((line, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: lines are positional and can repeat
						<p key={index}>{line}</p>
					))}
				{display.resultWithheld && (
					<span className={styles["system"]}>Result hidden</span>
				)}
			</div>
		</li>
	);
}

export function PostRollList({
	rolls,
	diceRules,
}: {
	rolls: PostRoll[];
	diceRules?: DiceRule[];
}) {
	if (rolls.length === 0) return null;
	return (
		<div className={styles["rolls"]}>
			<h4>Rolls</h4>
			<ul>
				{rolls.map((roll) => (
					<RollItem key={roll.id} roll={roll} diceRules={diceRules} />
				))}
			</ul>
		</div>
	);
}
