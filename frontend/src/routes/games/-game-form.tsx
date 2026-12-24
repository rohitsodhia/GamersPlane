import { useForm, useStore } from "@tanstack/react-form";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { JSONContent } from "@tiptap/core";
import clsx from "clsx";
import { type CSSProperties, useState } from "react";
import { Checkbox } from "#/components/Checkbox";
import { ComboBox } from "#/components/ComboBox";
import {
	type DiceRuleDraft,
	draftsError,
	draftsToRules,
	toDraft,
} from "#/components/dice/dice-rule-draft";
import Editor, { emptyContent, isContentEmpty } from "#/components/Editor";
import { Select } from "#/components/Select";
import { ApiError } from "#/lib/api";
import { DEFAULT_BACKGROUND_SETTINGS } from "#/lib/game-background";
import { useHbMargined } from "#/lib/use-hb-margined";
import { useUnsavedChangesWarning } from "#/lib/use-unsaved-changes-warning";
import {
	createGame,
	deleteGameBackground,
	type GameDetails,
	type NewGameInput,
	updateGame,
	uploadGameBackground,
} from "#/queries/game";
import { type BasicSystem, systemsQueryOptions } from "#/queries/systems";
import { AdvancedOptions } from "./-advanced-options";
import { DiceRules } from "./-dice-rules";
import styles from "./-game-form.module.css";
import {
	apiErrorText,
	type BackgroundDraft,
	errorMessage,
	isDiceRuleError,
	saveGameWithBackground,
} from "./-game-save";

function FieldError({ message }: { message: string | undefined }) {
	if (!message) return null;
	return <>{message}</>;
}

export function GameForm({
	title,
	game,
	initialError,
}: {
	title: string;
	game?: GameDetails;
	/** A message carried over from the create step (e.g. a failed background upload). */
	initialError?: string;
}) {
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const { data: systems } = useSuspenseQuery(systemsQueryOptions({ basic: true }));
	const existingBackground = game?.advanced_options?.background ?? null;
	const existingRules = game?.advanced_options?.dice_rules ?? [];
	const [diceRulesOpen, setDiceRulesOpen] = useState(existingRules.length > 0);
	const [showDiceErrors, setShowDiceErrors] = useState(false);
	const mutation = useMutation({
		mutationFn: (args: {
			data: NewGameInput;
			draft: BackgroundDraft;
			diceRules: DiceRuleDraft[];
		}) =>
			saveGameWithBackground({
				gameId: game?.id,
				hasExistingImage: existingBackground !== null,
				draft: args.draft,
				diceRules: draftsToRules(args.diceRules),
				hadDiceRules: existingRules.length > 0,
				ops: {
					create: (advanced) =>
						createGame({ ...args.data, advanced_options: advanced }),
					update: (gameId, advanced) =>
						updateGame(gameId, { ...args.data, advanced_options: advanced }),
					upload: uploadGameBackground,
					remove: deleteGameBackground,
				},
			}),
	});
	const [apiErrors, setApiErrors] = useState<string[]>(
		initialError ? [initialError] : [],
	);

	const form = useForm({
		defaultValues: {
			title: game?.title ?? "",
			systemId: game?.system ?? "custom",
			allowedCharSheets: game?.allowed_char_sheets ?? ["custom"],
			timesPer: game?.post_frequency.times_per ?? 1,
			perPeriod: game?.post_frequency.per_period ?? ("d" as "d" | "w"),
			numPlayers: game?.num_players ?? 2,
			charsPerPlayer: game?.chars_per_player ?? 1,
			description: (game?.description ?? emptyContent) as JSONContent,
			charGenInfo: (game?.char_gen_info ?? emptyContent) as JSONContent,
			isPublic: game?.public ?? false,
			recruitmentThreadId: game?.recruitment_thread_id
				? String(game.recruitment_thread_id)
				: "",
			background: {
				file: null,
				removed: false,
				settings: existingBackground
					? {
							position: existingBackground.position,
							size: existingBackground.size,
							fixed: existingBackground.fixed,
							color: existingBackground.color,
						}
					: DEFAULT_BACKGROUND_SETTINGS,
			} as BackgroundDraft,
			diceRules: existingRules.map((rule, index) => toDraft(rule, `saved-${index}`)),
		},
		onSubmitInvalid: ({ value }) => {
			if (!draftsError(value.diceRules)) return;
			setShowDiceErrors(true);
			setDiceRulesOpen(true);
		},
		onSubmit: async ({ value }) => {
			setApiErrors([]);
			try {
				const result = await mutation.mutateAsync({
					draft: value.background,
					diceRules: value.diceRules,
					data: {
						title: value.title,
						system_id: value.systemId,
						allowed_char_sheets: value.allowedCharSheets,
						post_frequency: `${value.timesPer}/${value.perPeriod}`,
						num_players: value.numPlayers,
						chars_per_player: value.charsPerPlayer,
						description: isContentEmpty(value.description) ? null : value.description,
						char_gen_info: isContentEmpty(value.charGenInfo) ? null : value.charGenInfo,
						public: value.isPublic,
						recruitment_thread_id: value.recruitmentThreadId
							? Number(value.recruitmentThreadId)
							: null,
						advanced_options: null,
					},
				});
				// Awaited so the game route's loader, which sets the tab title, sees the
				// renamed game.
				await queryClient.invalidateQueries({ queryKey: ["game"] });
				allowLeave();
				if (result.backgroundError) {
					navigate({
						to: "/games/$gameId/edit",
						params: { gameId: result.id },
						search: {
							backgroundError: `Game created, but the background failed to upload: ${result.backgroundError}`,
						},
					});
				} else {
					navigate({ to: "/games/$gameId", params: { gameId: result.id } });
				}
			} catch (exception) {
				setApiErrors(
					exception instanceof ApiError
						? exception.errors.map(apiErrorText)
						: [errorMessage(exception)],
				);
				if (exception instanceof ApiError && exception.errors.some(isDiceRuleError))
					setDiceRulesOpen(true);
			} finally {
				queryClient.invalidateQueries({ queryKey: ["game"] });
				queryClient.invalidateQueries({ queryKey: ["games"] });
			}
		},
	});

	const dirty = useStore(form.store, (state) => !state.isDefaultValue);
	const { allowLeave, modal } = useUnsavedChangesWarning(dirty);

	const hbMargined = useHbMargined<HTMLHeadingElement>();

	return (
		<div>
			{modal}
			<h1 className="headerbar" ref={hbMargined.ref}>
				{title}
			</h1>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				{apiErrors.length > 0 && (
					<div className="banner error-banner">
						<ul>
							{apiErrors.map((error) => (
								<li key={error}>{error}</li>
							))}
						</ul>
					</div>
				)}
				<form
					onSubmit={(e) => {
						e.preventDefault();
						form.handleSubmit();
					}}
					className={`grid-layout ${styles["game-form"]}`}
				>
					<form.Field
						name="title"
						validators={{
							onBlur: ({ value }) => {
								if (!value) return "Title is required.";
								if (value.length > 50) return "Title must be 50 characters or fewer.";
								return undefined;
							},
						}}
					>
						{(field) => (
							<div>
								<label htmlFor={field.name} className="center-vertically">
									Title:
								</label>
								<div>
									<input
										id={field.name}
										name={field.name}
										type="text"
										maxLength={50}
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(e) => field.handleChange(e.target.value)}
										className={clsx(
											styles["input-field"],
											field.state.meta.isValid ? "" : "field-invalid",
										)}
									/>
									{field.state.meta.errors[0] && (
										<div className="error">
											<FieldError message={field.state.meta.errors[0]} />
										</div>
									)}
								</div>
							</div>
						)}
					</form.Field>

					<form.Field name="systemId">
						{(field) => (
							<div>
								<label htmlFor={field.name} className="center-vertically">
									System:
								</label>
								<div>
									<Select
										id={field.name}
										name={field.name}
										items={systems}
										getId={(system: BasicSystem) => system.id}
										getLabel={(system: BasicSystem) => system.name}
										selectedId={field.state.value}
										onChange={(newSystemId) => {
											const oldSystemId = field.state.value;
											field.handleChange(newSystemId);
											form.setFieldValue("allowedCharSheets", (prev) => {
												const withoutOld = prev.filter((id) => id !== oldSystemId);
												return withoutOld.includes(newSystemId)
													? withoutOld
													: [...withoutOld, newSystemId];
											});
										}}
									/>
								</div>
							</div>
						)}
					</form.Field>

					<form.Field
						name="allowedCharSheets"
						validators={{
							onChange: ({ value }) =>
								value.length === 0
									? "You must allow at least one character sheet."
									: undefined,
						}}
					>
						{(field) => {
							const available = systems.filter(
								(system) => !field.state.value.includes(system.id),
							);
							return (
								<div>
									<label
										htmlFor="allowed-char-sheets-combo"
										className="center-vertically"
									>
										Allowed character sheets:
									</label>
									<div>
										<div>
											<ComboBox
												id="allowed-char-sheets-combo"
												name="allowed_char_sheet"
												items={available}
												getId={(system: BasicSystem) => system.id}
												getLabel={(system: BasicSystem) => system.name}
												selectedId={null}
												clearOnBlur
												onChange={(id, { clear }) => {
													if (id === null) return;
													field.handleChange([...field.state.value, id]);
													clear();
												}}
											/>
											{field.state.meta.errors[0] && (
												<div className="error">
													<FieldError message={field.state.meta.errors[0]} />
												</div>
											)}
										</div>
										{field.state.value.length > 0 && (
											<ul className={styles["char-sheet-list"]}>
												{field.state.value.map((id) => {
													const system = systems.find((s) => s.id === id);
													return (
														<li key={id}>
															{system?.name ?? id}{" "}
															<button
																type="button"
																onClick={() =>
																	field.handleChange(
																		field.state.value.filter(
																			(existing) => existing !== id,
																		),
																	)
																}
															>
																[ - ]
															</button>
														</li>
													);
												})}
											</ul>
										)}
									</div>
								</div>
							);
						}}
					</form.Field>

					<div>
						<label htmlFor="times-per" className="center-vertically">
							Post frequency:
						</label>
						<div>
							<form.Field name="timesPer">
								{(field) => (
									<input
										id="times-per"
										name="times_per"
										type="number"
										min={1}
										max={99}
										value={field.state.value}
										onChange={(e) => field.handleChange(Number(e.target.value))}
									/>
								)}
							</form.Field>
							{" time(s) per "}
							<form.Field name="perPeriod">
								{(field) => (
									<select
										name={field.name}
										value={field.state.value}
										onChange={(e) => field.handleChange(e.target.value as "d" | "w")}
									>
										<option value="d">day</option>
										<option value="w">week</option>
									</select>
								)}
							</form.Field>
						</div>
					</div>

					<form.Field name="numPlayers">
						{(field) => (
							<div>
								<label htmlFor={field.name} className="center-vertically">
									Number of players:
								</label>
								<div>
									<input
										id={field.name}
										name={field.name}
										type="number"
										min={1}
										max={99}
										value={field.state.value}
										onChange={(e) => field.handleChange(Number(e.target.value))}
									/>
								</div>
							</div>
						)}
					</form.Field>

					<form.Field name="charsPerPlayer">
						{(field) => (
							<div>
								<label htmlFor={field.name} className="center-vertically">
									Characters per player:
								</label>
								<div>
									<input
										id={field.name}
										type="number"
										min={1}
										max={9}
										name={field.name}
										value={field.state.value}
										onChange={(e) => field.handleChange(Number(e.target.value))}
									/>
								</div>
							</div>
						)}
					</form.Field>

					<form.Field name="description">
						{(field) => (
							<div className={styles["editor-row"]}>
								<label htmlFor={field.name} className="push-down">
									Description:
								</label>
								<div>
									<Editor
										id={field.name}
										value={field.state.value}
										onChange={(value) => field.handleChange(value)}
									/>
								</div>
							</div>
						)}
					</form.Field>

					<form.Field name="charGenInfo">
						{(field) => (
							<div className={styles["editor-row"]}>
								<label htmlFor={field.name} className="push-down">
									Character generation info:
								</label>
								<div>
									<Editor
										id={field.name}
										value={field.state.value}
										onChange={(value) => field.handleChange(value)}
									/>
								</div>
							</div>
						)}
					</form.Field>

					<form.Field name="isPublic">
						{(field) => (
							<div>
								<label htmlFor={field.name} className="center-vertically">
									Public:
								</label>
								<div>
									<Checkbox
										id={field.name}
										name={field.name}
										checked={field.state.value}
										onChange={(checked) => field.handleChange(checked)}
										className={styles["public-input"]}
									/>{" "}
									<span className={styles["small-text"]}>
										(Leave the game private if you'd like to try things out without
										exposing it to others)
									</span>
								</div>
							</div>
						)}
					</form.Field>

					<form.Field name="recruitmentThreadId">
						{(field) => (
							<div>
								<label htmlFor={field.name} className="center-vertically">
									Recruitment thread:
								</label>
								<div>
									<span className={styles["thread-url"]}>
										/forums/thread/
										<input
											id={field.name}
											name={field.name}
											type="number"
											min={1}
											value={field.state.value}
											onChange={(e) => field.handleChange(e.target.value)}
										/>
										/
									</span>
								</div>
							</div>
						)}
					</form.Field>

					<div className="is-container">
						<form.Field name="background">
							{(field) => (
								<AdvancedOptions
									background={field.state.value}
									onBackgroundChange={(value) => field.handleChange(value)}
									existingUrl={existingBackground?.url ?? null}
								/>
							)}
						</form.Field>
					</div>

					<div className="is-container">
						<form.Field
							name="diceRules"
							validators={{
								onSubmit: ({ value }) => draftsError(value),
							}}
						>
							{(field) => (
								<DiceRules
									rules={field.state.value}
									onChange={(value) => field.handleChange(value)}
									open={diceRulesOpen}
									onOpenChange={setDiceRulesOpen}
									showErrors={showDiceErrors}
								/>
							)}
						</form.Field>
					</div>

					<form.Subscribe
						selector={(state) =>
							[state.canSubmit, state.fieldMeta.diceRules?.errors[0]] as const
						}
					>
						{([canSubmit, diceError]) => (
							<div className="is-container">
								{diceError && (
									<div>
										<div className="error" role="alert">
											{diceError}
										</div>
									</div>
								)}
								<button
									type="submit"
									className="skew-btn"
									disabled={!canSubmit || mutation.isPending}
								>
									{game ? "Save" : "Create"}
								</button>
							</div>
						)}
					</form.Subscribe>
				</form>
			</div>
		</div>
	);
}
