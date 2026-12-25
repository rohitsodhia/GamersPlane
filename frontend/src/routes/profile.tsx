import { useForm } from "@tanstack/react-form";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { FadeOut } from "#/components/FadeOut";
import { FilterableListBox } from "#/components/FilterableListBox";
import { Select } from "#/components/Select";
import { ApiError } from "#/lib/api";
import { redirectToLoginOnAuthFailure, requireAuth } from "#/lib/auth-route";
import { pageTitle } from "#/lib/page-title";
import { useFlash } from "#/lib/use-flash";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	FORUM_SUB_TYPE_OPTIONS,
	type ForumSubType,
} from "#/queries/forumSubscriptions";
import {
	deleteUserAvatar,
	lfgSystemsQueryOptions,
	meFullQueryOptions,
	refreshMe,
	updateLfgSystems,
	updateUserAvatar,
	updateUserPassword,
	updateUserSettings,
} from "#/queries/me";
import { type BasicSystem, systemsQueryOptions } from "#/queries/systems";
import styles from "./profile.module.css";

// What each email's unsubscribe link turns off. The keys match the API's
// `Unsubscribe` values, and `<key>-email` is the setting's anchor id.
const UNSUBSCRIBE_SETTINGS = {
	pm: ["pmMail", false],
	newGame: ["newGameMail", false],
	gm: ["gmMail", false],
	game: ["gameMail", false],
	forum: ["forumSubType", "none"],
} as const;

type Unsubscribe = keyof typeof UNSUBSCRIBE_SETTINGS;

export const Route = createFileRoute("/profile")({
	head: () => pageTitle("Profile"),
	validateSearch: z.object({
		unsubscribe: z
			.enum(["pm", "newGame", "gm", "game", "forum"])
			.optional()
			.catch(undefined),
	}),
	beforeLoad: requireAuth,
	loader: ({ context, location }) =>
		redirectToLoginOnAuthFailure(
			Promise.all([
				context.queryClient.ensureQueryData(meFullQueryOptions),
				context.queryClient.ensureQueryData(lfgSystemsQueryOptions),
				context.queryClient.ensureQueryData(systemsQueryOptions({ basic: true })),
			]),
			location,
		),
	component: RouteComponent,
});

function RouteComponent() {
	const { data: me } = useSuspenseQuery(meFullQueryOptions);
	const { data: lfg } = useSuspenseQuery(lfgSystemsQueryOptions);
	const { data: systems } = useSuspenseQuery(systemsQueryOptions({ basic: true }));
	const queryClient = useQueryClient();
	const [profileSaved, flashProfileSaved] = useFlash();
	const [securitySaved, flashSecuritySaved] = useFlash();

	const updateSettingsMutation = useMutation({ mutationFn: updateUserSettings });
	const updateAvatarMutation = useMutation({ mutationFn: updateUserAvatar });
	const deleteAvatarMutation = useMutation({ mutationFn: deleteUserAvatar });
	const updatePasswordMutation = useMutation({ mutationFn: updateUserPassword });

	// A system disabled since it was picked would fail the API's validation, so
	// leave it out of the editable set.
	const enabledSystemIds = new Set(systems.map((system) => system.id));
	const savedLfgIds = lfg.systems
		.map((system) => system.id)
		.filter((id) => enabledSystemIds.has(id));
	// Saved systems first, then the rest, each in the list's existing order.
	// Derived from the saved selection only (not the form's value), so rows don't
	// jump while clicking; it refreshes when the cache updates after Save.
	const savedLfgIdSet = new Set(savedLfgIds);
	const lfgItems: BasicSystem[] = [
		...systems.filter((system) => savedLfgIdSet.has(system.id)),
		...systems.filter((system) => !savedLfgIdSet.has(system.id)),
	];

	const profileSettingsForm = useForm({
		defaultValues: {
			avatarFile: undefined as File | undefined,
			deleteAvatar: false,
			pronouns: me.pronouns ?? undefined,
			birthday: me.birthday ?? undefined,
			showAge: me.showAge ?? undefined,
			location: me.location ?? undefined,
			pmMail: me.pmMail ?? undefined,
			newGameMail: me.newGameMail ?? undefined,
			gmMail: me.gmMail ?? undefined,
			gameMail: me.gameMail ?? undefined,
			forumSubType: me.forumSubType,
			postSide: me.postSide,
			lookingForAGame: me.lookingForAGame ?? false,
			gameInterests: me.gameInterests ?? "",
			lfgSystems: savedLfgIds,
		},
		onSubmit: async ({ value }) => {
			const { avatarFile, deleteAvatar, lfgSystems, ...profile } = value;

			await updateSettingsMutation.mutateAsync(profile);
			const savedLfg = await updateLfgSystems(lfgSystems);
			queryClient.setQueryData(lfgSystemsQueryOptions.queryKey, savedLfg);
			if (avatarFile) {
				await updateAvatarMutation.mutateAsync(avatarFile);
			} else if (deleteAvatar) {
				await deleteAvatarMutation.mutateAsync();
			}

			await refreshMe(queryClient);

			setUnsubscribed(null);
			flashProfileSaved();
		},
	});

	const { unsubscribe } = Route.useSearch();
	const navigate = Route.useNavigate();
	const [unsubscribed, setUnsubscribed] = useState<{
		type: Unsubscribe;
		failed: boolean;
	} | null>(null);
	const handledUnsubscribe = useRef<Unsubscribe>(undefined);

	useEffect(() => {
		// The ref stops a second run of the effect from sending the request again
		if (handledUnsubscribe.current === unsubscribe) return;
		handledUnsubscribe.current = unsubscribe;
		if (!unsubscribe) return;

		const turnOff = async () => {
			const [setting, off] = UNSUBSCRIBE_SETTINGS[unsubscribe];
			try {
				await updateUserSettings({ [setting]: off });
				await refreshMe(queryClient);
				// A form the user has already touched ignores new default values, and
				// saving it would turn the emails back on
				profileSettingsForm.setFieldValue(setting, off, { dontUpdateMeta: true });
				setUnsubscribed({ type: unsubscribe, failed: false });
			} catch {
				setUnsubscribed({ type: unsubscribe, failed: true });
			}
			navigate({ search: {}, hash: true, replace: true, resetScroll: false });
		};

		document.getElementById(`${unsubscribe}-email`)?.scrollIntoView();
		turnOff();
	}, [unsubscribe, queryClient, navigate, profileSettingsForm]);

	const unsubscribeNotice = (type: Unsubscribe) => {
		if (unsubscribed?.type !== type) return null;
		return unsubscribed.failed ? (
			<div className="error" role="alert">
				We couldn't turn these emails off. Change the setting here and press Save.
			</div>
		) : (
			<span className={styles["save-indicator"]} role="status">
				Turned off
			</span>
		);
	};

	const securityForm = useForm({
		defaultValues: {
			oldPassword: "",
			password: "",
			confirmPassword: "",
		},
		onSubmit: async ({ value, formApi }) => {
			await updatePasswordMutation.mutateAsync(value);

			formApi.reset();

			flashSecuritySaved();
		},
	});

	const profileHbMargined = useHbMargined<HTMLHeadingElement>();
	const securityHbMargined = useHbMargined<HTMLHeadingElement>();

	return (
		<div className={styles["edit-profile-page"]}>
			<h1 className="headerbar">Edit Settings</h1>
			<h2 className="headerbar" ref={profileHbMargined.ref}>
				Profile
			</h2>
			<form
				id="profile-settings-form"
				onSubmit={(e) => {
					e.preventDefault();
					profileSettingsForm.handleSubmit();
				}}
				className="grid-layout"
				style={{ marginInline: `${profileHbMargined.margin}px` }}
			>
				<div>
					<div>User Since</div>
					<div>
						{new Intl.DateTimeFormat("en-US", {
							dateStyle: "long",
							timeStyle: "short",
						}).format(me.joinDate)}
					</div>
				</div>
				<div className={styles["edit-settings_avatar"]}>
					<label htmlFor="edit-settings_avatar-file">Avatar</label>
					<div>
						<div id="edit-settings_avatar-disp">
							<img src={me?.avatar} alt="Your avatar" />
							<profileSettingsForm.Field name="deleteAvatar">
								{(field) => (
									<div>
										<input
											id="edit-settings_avatar-delete"
											name={field.name}
											type="checkbox"
											checked={field.state.value}
											onChange={(e) => field.handleChange(e.target.checked)}
										/>
										<label htmlFor="edit-settings_avatar-delete">Delete avatar</label>
									</div>
								)}
							</profileSettingsForm.Field>
						</div>
						<profileSettingsForm.Field name="avatarFile">
							{(field) => (
								<input
									id="edit-settings_avatar-file"
									type="file"
									accept="image/*"
									onChange={(e) => field.handleChange(e.target.files?.[0] ?? undefined)}
								/>
							)}
						</profileSettingsForm.Field>
						<p>
							Only images at least 150px by 150px will be accepted, with a maximum file
							size of 1MB.
						</p>
						<p>The images may be shrunk for GP use.</p>
					</div>
				</div>

				<profileSettingsForm.Field name="pronouns">
					{(field) => (
						<div>
							<label htmlFor={field.name} className="center-vertically">
								Pronouns
							</label>
							<div>
								<input
									id={field.name}
									name={field.name}
									type="text"
									value={field.state.value}
									onBlur={field.handleBlur}
									onChange={(e) => field.handleChange(e.target.value)}
								/>
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="birthday">
					{(field) => (
						<div>
							<label htmlFor={field.name} className="center-vertically">
								Birthday
							</label>
							<div>
								<input
									id={field.name}
									name={field.name}
									type="date"
									value={field.state.value}
									onBlur={field.handleBlur}
									onChange={(e) => field.handleChange(e.target.value)}
								/>
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="showAge">
					{(field) => (
						<div>
							<label htmlFor={field.name}>Show Age?</label>
							<div>
								<input
									id={field.name}
									name={field.name}
									type="checkbox"
									checked={field.state.value}
									onChange={(e) => field.handleChange(e.target.checked)}
								/>
								<span className="explanation">
									Only your age will be shown, not your full birthday.
								</span>
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="location">
					{(field) => (
						<div>
							<label htmlFor={field.name} className="center-vertically">
								Location
							</label>
							<div>
								<input
									id={field.name}
									name={field.name}
									type="text"
									value={field.state.value}
									onBlur={field.handleBlur}
									onChange={(e) => field.handleChange(e.target.value)}
								/>
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="pmMail">
					{(field) => (
						<div>
							<div id="pm-email" className={styles["email-setting"]}>
								Receive PM emails?
							</div>
							<div>
								<input
									id="edit-settings_pm-mail-yes"
									type="radio"
									name={field.name}
									checked={field.state.value === true}
									onChange={() => field.handleChange(true)}
								/>
								<label htmlFor="edit-settings_pm-mail-yes">Yes</label>
								<input
									id="edit-settings_pm-mail-no"
									type="radio"
									name={field.name}
									checked={field.state.value === false}
									onChange={() => field.handleChange(false)}
								/>
								<label htmlFor="edit-settings_pm-mail-no">No</label>
								{unsubscribeNotice("pm")}
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="gmMail">
					{(field) => (
						<div>
							<div id="gm-email" className={styles["email-setting"]}>
								Receive GM emails?
							</div>
							<div>
								<input
									id="edit-settings_gm-mail-yes"
									type="radio"
									name={field.name}
									checked={field.state.value === true}
									onChange={() => field.handleChange(true)}
								/>
								<label htmlFor="edit-settings_gm-mail-yes">Yes</label>
								<input
									id="edit-settings_gm-mail-no"
									type="radio"
									name={field.name}
									checked={field.state.value === false}
									onChange={() => field.handleChange(false)}
								/>
								<label htmlFor="edit-settings_gm-mail-no">No</label>
								{unsubscribeNotice("gm")}
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="gameMail">
					{(field) => (
						<div>
							<div id="game-email" className={styles["email-setting"]}>
								Receive game emails?
							</div>
							<div>
								<input
									id="edit-settings_game-mail-yes"
									type="radio"
									name={field.name}
									checked={field.state.value === true}
									onChange={() => field.handleChange(true)}
								/>
								<label htmlFor="edit-settings_game-mail-yes">Yes</label>
								<input
									id="edit-settings_game-mail-no"
									type="radio"
									name={field.name}
									checked={field.state.value === false}
									onChange={() => field.handleChange(false)}
								/>
								<label htmlFor="edit-settings_game-mail-no">No</label>
								{unsubscribeNotice("game")}
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="forumSubType">
					{(field) => (
						<div>
							<div id="forum-email" className={styles["email-setting"]}>
								<span id="edit-settings_forum-sub-type-label">
									Forum subscription emails
								</span>
							</div>
							<div>
								<Select
									id="edit-settings_forum-sub-type"
									name={field.name}
									ariaLabelledBy="edit-settings_forum-sub-type-label"
									items={FORUM_SUB_TYPE_OPTIONS}
									getId={(option) => option.id}
									getLabel={(option) => option.label}
									selectedId={field.state.value}
									onChange={(id) => field.handleChange(id as ForumSubType)}
								/>
								{unsubscribeNotice("forum")}
								<div className="explanation">
									{
										FORUM_SUB_TYPE_OPTIONS.find(
											(option) => option.id === field.state.value,
										)?.description
									}{" "}
									<Link to="/forums/subscriptions">Manage subscriptions</Link>
								</div>
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="postSide">
					{(field) => (
						<div>
							<div>Post side</div>
							<div>
								<input
									id="edit-settings_post-side-right"
									type="radio"
									name={field.name}
									value="r"
									checked={field.state.value === "r"}
									onChange={() => field.handleChange("r")}
								/>
								<label htmlFor="edit-settings_post-side-right">Right</label>
								<input
									id="edit-settings_post-side-left"
									type="radio"
									name={field.name}
									value="l"
									checked={field.state.value === "l"}
									onChange={() => field.handleChange("l")}
								/>
								<label htmlFor="edit-settings_post-side-left">Left</label>
								<input
									id="edit-settings_post-side-conversation"
									type="radio"
									name={field.name}
									value="c"
									checked={field.state.value === "c"}
									onChange={() => field.handleChange("c")}
								/>
								<label htmlFor="edit-settings_post-side-conversation">
									Conversation
								</label>
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="lookingForAGame">
					{(field) => (
						<div>
							<div>Currently looking for a game?</div>
							<div>
								<input
									id="edit-settings_lfg-yes"
									type="radio"
									name={field.name}
									checked={field.state.value === true}
									onChange={() => field.handleChange(true)}
								/>
								<label htmlFor="edit-settings_lfg-yes">Yes</label>
								<input
									id="edit-settings_lfg-no"
									type="radio"
									name={field.name}
									checked={field.state.value === false}
									onChange={() => field.handleChange(false)}
								/>
								<label htmlFor="edit-settings_lfg-no">No</label>
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="gameInterests">
					{(field) => (
						<div>
							<label htmlFor="gameInterests">What games are you into?</label>
							<div>
								<textarea
									id={field.name}
									name={field.name}
									value={field.state.value}
									onBlur={field.handleBlur}
									onChange={(e) => field.handleChange(e.target.value)}
								/>
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				{/* The form rows are display: contents, so the anchor sits on the label. */}
				<profileSettingsForm.Field name="lfgSystems">
					{(field) => (
						<div>
							<div id="new-game-notifications">Notify me about games in</div>
							<div>
								<FilterableListBox
									selectionMode="multiple"
									id="edit-settings_lfg-systems"
									label="Systems"
									hideLabel
									placeholder="Filter systems..."
									items={lfgItems}
									getId={(system: BasicSystem) => system.id}
									getLabel={(system: BasicSystem) => system.name}
									selectedIds={field.state.value}
									onChange={(ids) => field.handleChange(ids)}
									maxVisibleItems={8}
								/>
								<div className={styles["lfg-count"]} aria-live="polite">
									{field.state.value.length} selected
								</div>
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Field name="newGameMail">
					{(field) => (
						<div>
							<div id="newGame-email" className={styles["email-setting"]}>
								Receive new game emails?
							</div>
							<div>
								<input
									id="edit-settings_new-game-mail-yes"
									type="radio"
									name={field.name}
									checked={field.state.value === true}
									onChange={() => field.handleChange(true)}
								/>
								<label htmlFor="edit-settings_new-game-mail-yes">Yes</label>
								<input
									id="edit-settings_new-game-mail-no"
									type="radio"
									name={field.name}
									checked={field.state.value === false}
									onChange={() => field.handleChange(false)}
								/>
								<label htmlFor="edit-settings_new-game-mail-no">No</label>
								{unsubscribeNotice("newGame")}
							</div>
						</div>
					)}
				</profileSettingsForm.Field>

				<profileSettingsForm.Subscribe selector={(state) => state.canSubmit}>
					{(canSubmit) => (
						<div className="is-container center">
							<button type="submit" disabled={!canSubmit} className="skew-btn">
								Save
							</button>
							<FadeOut active={profileSaved} className={styles["save-indicator"]}>
								Saved
							</FadeOut>
						</div>
					)}
				</profileSettingsForm.Subscribe>
			</form>

			<h2 className="headerbar hb-dark" ref={securityHbMargined.ref}>
				Security
			</h2>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					securityForm.handleSubmit();
				}}
				className={`grid-layout ${styles["security-form"]}`}
				style={{ marginInline: `${securityHbMargined.margin}px` }}
			>
				<div className="span-two-col">
					If you're looking to change your username or email, please email
					contact@gamersplane.com; I've had to temporarily disable the automatic
					functionality.
				</div>
				<securityForm.Field name="oldPassword">
					{(field) => (
						<div>
							<label htmlFor={field.name} className="center-vertically">
								Old Password
							</label>
							<div>
								<input
									id={field.name}
									name={field.name}
									type="password"
									maxLength={32}
									value={field.state.value}
									onChange={(e) => field.handleChange(e.target.value)}
								/>
								{updatePasswordMutation.error instanceof ApiError &&
									updatePasswordMutation.error.errors.some(
										(err) => err.code === "invalid_old_password",
									) && <div className="error">Your old password is wrong</div>}
							</div>
						</div>
					)}
				</securityForm.Field>
				<securityForm.Field
					name="password"
					validators={{
						onChange: ({ value }) =>
							value.length > 0 && value.length < 8
								? "Password too short"
								: value.length > 32
									? "Password too long"
									: undefined,
					}}
				>
					{(field) => (
						<div>
							<label htmlFor={field.name} className="center-vertically">
								Change Password
							</label>
							<div>
								<input
									id={field.name}
									name={field.name}
									type="password"
									maxLength={32}
									value={field.state.value}
									onChange={(e) => field.handleChange(e.target.value)}
									autoComplete="new-password"
								/>
								<div className="explanation">
									Password must be between 8-32 characters
								</div>
								{field.state.meta.errors.length > 0 && (
									<div className="error">{field.state.meta.errors.join(", ")}</div>
								)}
							</div>
						</div>
					)}
				</securityForm.Field>
				<securityForm.Field
					name="confirmPassword"
					validators={{
						onBlurListenTo: ["password"],
						onBlur: ({ value, fieldApi }) =>
							value.length > 0 && value !== fieldApi.form.getFieldValue("password")
								? "Passwords don't match"
								: undefined,
					}}
				>
					{(field) => (
						<>
							<div>
								<label htmlFor={field.name} className="center-vertically">
									Confirm Password
								</label>
								<div>
									<input
										id={field.name}
										name={field.name}
										type="password"
										maxLength={32}
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(e) => field.handleChange(e.target.value)}
										autoComplete="new-password"
									/>
									{field.state.meta.errors.length > 0 && (
										<div className="error">{field.state.meta.errors.join(", ")}</div>
									)}
								</div>
							</div>
						</>
					)}
				</securityForm.Field>
				<securityForm.Subscribe selector={(state) => state.canSubmit}>
					{(canSubmit) => (
						<div className="is-container center">
							<button type="submit" disabled={!canSubmit} className="skew-btn">
								Save
							</button>
							<FadeOut active={securitySaved} className={styles["save-indicator"]}>
								Saved
							</FadeOut>
						</div>
					)}
				</securityForm.Subscribe>
			</form>
		</div>
	);
}
