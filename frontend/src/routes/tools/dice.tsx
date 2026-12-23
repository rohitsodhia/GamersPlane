import { useMutation } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import clsx from "clsx";
import { type CSSProperties, useState } from "react";
import { DiceSyntaxHelp } from "#/components/dice/DiceSyntaxHelp";
import PbtaRollControls from "#/components/dice/PbtaRollControls";
import {
	PBTA_DEFAULTS,
	pbtaFieldErrors,
	pbtaOptions,
	pbtaRollString,
} from "#/components/dice/pbta-roll";
import RollResultDisplay from "#/components/dice/RollResultDisplay";
import StarWarsFFGDie from "#/components/dice/StarWarsFFGDie";
import TorRollControls from "#/components/dice/TorRollControls";
import {
	TOR_DEFAULTS,
	torErrorMessage,
	torFieldErrors,
	torOptions,
} from "#/components/dice/tor-roll";
import { ApiError } from "#/lib/api";
import { pageHead } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { uuid } from "#/lib/uuid";
import {
	type DiceSystem,
	type FengShuiRollType,
	type RollDiceParams,
	type RollDiceResult,
	rollDice,
	STARWARS_DICE,
	type StarWarsFFGDieType,
} from "#/queries/dice";
import styles from "./dice.module.css";

const SYSTEM_LABELS: Record<DiceSystem, string> = {
	basic: "Basic Dice",
	fate: "Fate Dice",
	fengshui: "Feng Shui Dice",
	pbta: "PbtA",
	starwarsffg: "Star Wars FFG",
	tor: "The One Ring",
};

const BASIC_QUICK_DICE = ["d4", "d6", "d8", "d10", "d12", "d20", "d100"];

type RollEntry = {
	id: string;
	system: DiceSystem;
	result: RollDiceResult;
};

type PoolDie = {
	id: string;
	type: StarWarsFFGDieType;
};

function clamp(value: number, min: number, max: number) {
	return Math.min(max, Math.max(min, value));
}

export const Route = createFileRoute("/tools/dice")({
	head: () =>
		pageHead(
			"Dice Roller",
			"A free online dice roller for tabletop RPGs: roll any dice, keep highest or lowest, and more.",
		),
	component: RouteComponent,
});

function RouteComponent() {
	const [system, setSystem] = useState<DiceSystem>("basic");
	const [rolls, setRolls] = useState<RollEntry[]>([]);

	const [basicDice, setBasicDice] = useState("");

	const [pool, setPool] = useState<PoolDie[]>([]);

	const [fateCount, setFateCount] = useState("4");

	const [fengshuiAV, setFengshuiAV] = useState("0");
	const [fengshuiType, setFengshuiType] = useState<FengShuiRollType>("standard");

	const [pbta, setPbta] = useState(PBTA_DEFAULTS);
	const [pbtaAttempted, setPbtaAttempted] = useState(false);
	const pbtaErrors = pbtaFieldErrors(pbta);

	const [tor, setTor] = useState({ ...TOR_DEFAULTS, roll: "2" });
	const [torAttempted, setTorAttempted] = useState(false);
	const torErrors = torFieldErrors(tor);
	const torError = torErrorMessage(torErrors);

	const rollMutation = useMutation({
		mutationFn: rollDice,
		onSuccess: (result, variables) => {
			setRolls((prev) => [{ id: uuid(), system: variables.system, result }, ...prev]);
		},
	});

	const doRoll = (params: RollDiceParams) => rollMutation.mutate(params);

	const hbMarginedH1 = useHbMargined<HTMLHeadingElement>();
	const hbMarginedH2 = useHbMargined<HTMLHeadingElement>();

	return (
		<div className={styles["page"]}>
			<h1 className="headerbar" ref={hbMarginedH1.ref}>
				Dice Roller
			</h1>

			<div
				className={styles["main-wrapper"]}
				style={{ "--hb-margin": `${hbMarginedH1.margin}px` } as CSSProperties}
			>
				<div className={styles["roller"]}>
					<div className="controls-container">
						<div className="trapezoid">
							<select
								name="dice_system"
								className={styles["system-select"]}
								value={system}
								onChange={(e) => setSystem(e.target.value as DiceSystem)}
							>
								<option value="basic">Basic Dice</option>
								<option value="fate">Fate Dice</option>
								<option value="fengshui">Feng Shui</option>
								<option value="pbta">PbtA</option>
								<option value="starwarsffg">Star Wars FFG</option>
								<option value="tor">The One Ring</option>
							</select>
						</div>
					</div>
					<h2 className="headerbar hb-dark has-topper" ref={hbMarginedH2.ref}>
						{SYSTEM_LABELS[system]}
					</h2>

					<div style={{ marginInline: `${hbMarginedH2.margin}px` }}>
						{system === "basic" && (
							<div>
								<p>
									Dice should be in the format
									<br />
									(number of dice)d(die type)(modifier)
								</p>
								<p>Separate rolls should be separated by commas or on new lines.</p>
								<p>
									<i>Example: 2d4, 3d6+4, d20adv</i>
								</p>
								<form
									className={styles["basic-form"]}
									onSubmit={(e) => {
										e.preventDefault();
										if (basicDice.trim().length === 0) return;
										doRoll({ system: "basic", roll: basicDice });
									}}
								>
									<div className={styles["basic-fields"]}>
										<textarea
											id="basic-dice"
											name="basic_dice"
											className={styles["basic-dice-input"]}
											value={basicDice}
											onChange={(e) => setBasicDice(e.target.value)}
											onKeyDown={(e) => {
												if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
													e.preventDefault();
													e.currentTarget.form?.requestSubmit();
												}
											}}
										/>
										<div>
											<button type="submit" className="skew-btn">
												Roll
											</button>
											<DiceSyntaxHelp />
										</div>
									</div>
									<div className={styles["indiv-dice"]}>
										{BASIC_QUICK_DICE.map((die) => (
											<button
												key={die}
												type="button"
												className="skew-btn"
												onClick={() => doRoll({ system: "basic", roll: die })}
											>
												{die}
											</button>
										))}
									</div>
								</form>
							</div>
						)}

						{system === "starwarsffg" && (
							<div className={styles["starwars-panel"]}>
								<div>
									<div className={styles["dice-pool"]}>
										{pool.map((die) => (
											<button
												key={die.id}
												type="button"
												title="Remove die"
												onClick={() =>
													setPool((p) => p.filter((other) => other.id !== die.id))
												}
											>
												<StarWarsFFGDie dieType={die.type} />
											</button>
										))}
									</div>
									<div className={styles["starwars-roll-wrapper"]}>
										<button
											type="button"
											className="skew-btn"
											disabled={pool.length === 0}
											onClick={() =>
												doRoll({
													system: "starwarsffg",
													roll: pool.map((die) => die.type).join(","),
												})
											}
										>
											Roll
										</button>
										<button type="button" onClick={() => setPool([])}>
											Clear
										</button>
									</div>
									<p>
										Click on a die above to remove it from the dice pool.
										<br />
										Click on a die below to add it to the dice pool.
									</p>
									<div className={styles["starwars-grid"]}>
										{STARWARS_DICE.map(({ type, label }) => (
											<button
												key={type}
												type="button"
												className={clsx(styles["add-dice-link"], styles[`add-${type}`])}
												onClick={() => setPool((p) => [...p, { id: uuid(), type }])}
											>
												<StarWarsFFGDie dieType={type} />
												<span>{label}</span>
											</button>
										))}
									</div>
								</div>
							</div>
						)}

						{system === "fate" && (
							<div className={styles["simple-panel"]}>
								<label htmlFor="fate-count">Number of dice: </label>
								<input
									id="fate-count"
									name="fate_count"
									type="text"
									value={fateCount}
									autoComplete="off"
									onChange={(e) => setFateCount(e.target.value.replace(/\D/g, ""))}
								/>
								<button
									type="button"
									className="skew-btn"
									onClick={() =>
										doRoll({
											system: "fate",
											roll: String(clamp(Number.parseInt(fateCount, 10) || 1, 1, 50)),
										})
									}
								>
									Roll
								</button>
							</div>
						)}

						{system === "fengshui" && (
							<div className={styles["simple-panel"]}>
								<label htmlFor="fengshui-av">Action Value: </label>
								<input
									id="fengshui-av"
									name="fengshui_av"
									type="number"
									min={0}
									step={1}
									value={fengshuiAV}
									onChange={(e) => setFengshuiAV(e.target.value)}
								/>
								<select
									id="fengshui-type"
									name="fengshui_type"
									value={fengshuiType}
									onChange={(e) => setFengshuiType(e.target.value as FengShuiRollType)}
								>
									<option value="standard">Standard</option>
									<option value="fortune">Fortune</option>
									<option value="closed">Closed</option>
								</select>
								<button
									type="button"
									className="skew-btn"
									onClick={() =>
										doRoll({
											system: "fengshui",
											roll: String(clamp(Number.parseInt(fengshuiAV, 10) || 0, 0, 50)),
											rollType: fengshuiType,
										})
									}
								>
									Roll
								</button>
							</div>
						)}

						{system === "pbta" && (
							<form
								className={styles["controls-panel"]}
								onSubmit={(e) => {
									e.preventDefault();
									setPbtaAttempted(true);
									if (pbtaErrors.roll) return;
									doRoll({
										system: "pbta",
										roll: pbtaRollString(pbta.roll),
										...pbtaOptions(pbta),
									});
								}}
							>
								<PbtaRollControls
									value={pbta}
									onChange={(patch) => setPbta((prev) => ({ ...prev, ...patch }))}
									errors={pbtaAttempted ? pbtaErrors : {}}
								/>
								{pbtaAttempted && pbtaErrors.roll && (
									<div className="error" role="alert">
										{pbtaErrors.roll}
									</div>
								)}
								<button type="submit" className="skew-btn">
									Roll
								</button>
							</form>
						)}

						{system === "tor" && (
							<form
								className={styles["controls-panel"]}
								onSubmit={(e) => {
									e.preventDefault();
									setTorAttempted(true);
									if (torError) return;
									doRoll({ system: "tor", roll: tor.roll.trim(), ...torOptions(tor) });
								}}
							>
								<TorRollControls
									value={tor}
									onChange={(patch) => setTor((prev) => ({ ...prev, ...patch }))}
									errors={torAttempted ? torErrors : {}}
								/>
								{torAttempted && torError && (
									<div className="error" role="alert">
										{torError}
									</div>
								)}
								<button type="submit" className="skew-btn">
									Roll
								</button>
							</form>
						)}
					</div>
				</div>

				<div className={styles["dice-space"]}>
					{rollMutation.isError && (
						<p role="alert" className={styles["error"]}>
							{rollMutation.error instanceof ApiError
								? rollMutation.error.errors.map((e) => e.detail).join(", ")
								: "Something went wrong rolling those dice."}
						</p>
					)}
					{rolls.map((entry, index) => (
						<div key={entry.id} className={clsx(index === 0 && styles["newest-roll"])}>
							<div>
								<RollResultDisplay system={entry.system} result={entry.result} />
							</div>
						</div>
					))}
				</div>
			</div>
		</div>
	);
}
