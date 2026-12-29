import { useForm, useStore } from "@tanstack/react-form";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { JSONContent } from "@tiptap/core";
import clsx from "clsx";
import { useState } from "react";
import { Checkbox } from "#/components/Checkbox";
import Editor, { emptyContent, isContentEmpty } from "#/components/Editor";
import type { ContentMention } from "#/components/tiptap/tiptap-node/mention-node/mention";
import { TITLE_MAX_LENGTH, titleError } from "#/lib/titles";
import { useHbMargined } from "#/lib/use-hb-margined";
import { useUnsavedChangesWarning } from "#/lib/use-unsaved-changes-warning";
import {
	type ForumBreadcrumbs,
	type ForumPermission,
	forumCharactersQueryOptions,
	forumDecksQueryOptions,
} from "#/queries/forums";
import { meQueryOptions } from "#/queries/me";
import type {
	NewDrawInput,
	NewRollInput,
	PostedAs,
	PostedNpc,
	PostRoll,
	RollVisibilityInput,
} from "#/queries/posts";
import type { ContentNpc } from "#/queries/quick-npcs";
import type { PollData, PollInput, ThreadOptions } from "#/queries/threads";
import {
	type AttachmentAccess,
	type Attachments,
	attachmentAccess,
	attachmentErrors,
	buildAttachmentPayload,
	emptyAttachments,
	rollsBlockedReason,
} from "./-attachment-rows";
import { Breadcrumbs } from "./-breadcrumbs";
import { PollEditor, pollHasErrors } from "./-poll-editor";
import {
	effectivePoll,
	newPollState,
	type PollState,
	pollPayload,
	pollStateFromData,
} from "./-poll-editor-state";
import { npcLibraryOf, PLAYER, type PostAsValue } from "./-post-as";
import { PostAsPicker } from "./-post-as-picker";
import { PostAttachmentsEditor } from "./-post-attachments";
import styles from "./-post-form.module.css";
import { changedRollVisibility, initialVisibility } from "./-post-rolls";
import { RollVisibilityEditor } from "./-roll-visibility-editor";
import type { ThreadOptionsValues } from "./-thread-options";
import { useSheetRollTarget } from "./-use-sheet-roll-target";

// Each option needs a forum permission to set; mirrors OPTION_VERBS in the API.
const optionCheckboxes = [
	{ name: "options.sticky", label: "Sticky thread", permission: "forum_moderate" },
	{ name: "options.locked", label: "Lock thread", permission: "forum_moderate" },
	{
		name: "options.allow_public_posting",
		label: "Allow public posting",
		permission: "forum_moderate",
	},
	{
		name: "options.allow_rolls",
		label: "Allow adding rolls to posts",
		permission: "forum_add_rolls",
	},
	{
		name: "options.allow_draws",
		label: "Allow adding draws to posts",
		permission: "forum_add_draws",
	},
] as const satisfies readonly {
	name: string;
	label: string;
	permission: ForumPermission;
}[];

function FieldError({ message }: { message: string | undefined }) {
	if (!message) return null;
	return <>{message}</>;
}

type PostFormFields = {
	title: string;
	body: JSONContent;
	options: ThreadOptionsValues;
	// Only meaningful when editing; a minor edit skips the Discord ping.
	minorEdit: boolean;
	postedAs: PostAsValue;
};

export const noOptions: ThreadOptionsValues = {
	sticky: false,
	locked: false,
	allow_public_posting: false,
	allow_rolls: false,
	allow_draws: false,
	discord_webhook: "",
};

export type PostFormValues = PostFormFields & {
	rolls: NewRollInput[];
	draws: NewDrawInput[];
	rollVisibility: RollVisibilityInput[];
	// What the request's `poll` key holds; undefined when the poll is unchanged (or
	// there is none) and the key should be left out.
	poll: PollInput | null | undefined;
};

export function PostForm({
	pageId,
	headerTitle,
	headerSuffix,
	forum,
	defaultTitle = "",
	defaultBody = emptyContent,
	showThreadOptions = true,
	defaultOptions = noOptions,
	permissions = [],
	threadOptions,
	canAddAttachments = true,
	acceptSheetRolls = false,
	existingRolls = [],
	existingPoll = null,
	showMinorEdit = false,
	showPostAs = true,
	postAsThreadId,
	defaultPostedAs = null,
	defaultPostedNpc = null,
	defaultContentNpcs = [],
	defaultContentMentions = [],
	submitLabel,
	isSubmitting = false,
	apiErrors,
	onSubmit,
}: {
	pageId: string;
	headerTitle: string;
	// Dropped on narrow screens, where a long one wraps the header bar.
	headerSuffix?: string;
	forum: ForumBreadcrumbs;
	defaultTitle?: string;
	defaultBody?: JSONContent;
	showThreadOptions?: boolean;
	// What the options start as (editing a thread's first post).
	defaultOptions?: ThreadOptionsValues;
	// The user's permissions on the forum; decides which thread options show, and
	// whether rolls and draws can be added.
	permissions?: ForumPermission[];
	// The existing thread's options, when they aren't being set here (editing).
	threadOptions?: Pick<ThreadOptions, "allow_rolls" | "allow_draws">;
	// False when the user can't add rolls or draws to this post (not its author).
	canAddAttachments?: boolean;
	// Takes rolls clicked on the game bar's character sheet, as new rows (an edit
	// adds rolls; the ones already posted can't be changed or removed).
	acceptSheetRolls?: boolean;
	// The rolls already on the post (editing); their visibility can be changed here.
	existingRolls?: PostRoll[];
	// The thread's poll, when editing its first post.
	existingPoll?: PollData | null;
	showMinorEdit?: boolean;
	// False hides the "Post as" picker (editing someone else's post).
	showPostAs?: boolean;
	// Scopes the character list to a thread; unset for a new thread.
	postAsThreadId?: number;
	// The character the post is written as (editing); null is the user.
	defaultPostedAs?: Pick<PostedAs, "id" | "name" | "avatar" | "avatar_id"> | null;
	// The quick NPC the post is written as (editing).
	defaultPostedNpc?: PostedNpc | null;
	// The quick NPCs the existing body's speech blocks name (editing), so one that
	// has since been deleted still shows.
	defaultContentNpcs?: ContentNpc[];
	// The users the existing body's mentions name (editing), so the chips show names.
	defaultContentMentions?: ContentMention[];
	submitLabel: string;
	isSubmitting?: boolean;
	apiErrors: string[];
	// Call `allowLeave` once the save has succeeded, before navigating away.
	onSubmit: (value: PostFormValues, allowLeave: () => void) => void | Promise<void>;
}) {
	const hbMarginedHeader = useHbMargined<HTMLHeadingElement>();
	const hbMarginedOptions = useHbMargined<HTMLHeadingElement>();

	const [optionsState, setOptionsState] = useState<"options" | "poll" | "dice_decks">(
		showThreadOptions ? "options" : "dice_decks",
	);

	const [attachments, setAttachments] = useState<Attachments>(emptyAttachments);
	const [showAttachmentErrors, setShowAttachmentErrors] = useState(false);
	const [rollVisibility, setRollVisibility] = useState(() =>
		initialVisibility(existingRolls),
	);
	const hbMarginedVisibility = useHbMargined<HTMLHeadingElement>();

	// The poll as loaded, to tell whether it changed; null for none. The form itself
	// is always there, and while it's blank (see `effectivePoll`) there's no poll.
	const [initialPoll] = useState<PollState | null>(() =>
		existingPoll ? pollStateFromData(existingPoll) : null,
	);
	const [poll, setPoll] = useState<PollState>(() => initialPoll ?? newPollState());
	const pollToSave = effectivePoll(poll);
	const [showPollErrors, setShowPollErrors] = useState(false);

	const form = useForm({
		defaultValues: {
			title: defaultTitle,
			body: defaultBody,
			options: defaultOptions,
			// An edit is assumed minor unless the author unticks it.
			minorEdit: true as boolean,
			postedAs: (defaultPostedNpc
				? {
						characterId: null,
						avatarId: null,
						npc: {
							id: defaultPostedNpc.id,
							name: defaultPostedNpc.name,
							imageId: null,
						},
					}
				: defaultPostedAs
					? { characterId: defaultPostedAs.id, avatarId: defaultPostedAs.avatar_id }
					: PLAYER) as PostAsValue,
		} satisfies PostFormFields,
		onSubmit: async ({ value }) => {
			const pollProblems = canAddPoll && pollHasErrors(pollToSave);
			const attachmentProblems = Object.keys(attachmentRowErrors).length > 0;
			if (pollProblems || attachmentProblems) {
				setShowPollErrors(pollProblems);
				setShowAttachmentErrors(attachmentProblems);
				setOptionsState(pollProblems ? "poll" : "dice_decks");
				return;
			}
			// From the options being sent, so rows can't go out with their option off.
			const submitAccess: AttachmentAccess = canAddAttachments
				? attachmentAccess(
						showThreadOptions ? value.options : attachmentOptions,
						permissions,
					)
				: { rolls: false, draws: false };
			await onSubmit(
				{
					...value,
					...buildAttachmentPayload(attachments, submitAccess),
					rollVisibility: changedRollVisibility(existingRolls, rollVisibility),
					poll: canAddPoll ? pollPayload(initialPoll, pollToSave) : undefined,
				},
				allowLeave,
			);
		},
	});

	// Poll, attachment, and roll-visibility edits live outside the form and don't
	// count.
	const formDirty = useStore(form.store, (state) => !state.isDefaultValue);
	const { allowLeave, modal } = useUnsavedChangesWarning(formDirty);

	const { data: charactersData } = useQuery({
		...forumCharactersQueryOptions(forum.id, postAsThreadId),
		enabled: showPostAs,
	});
	const { data: me } = useQuery({ ...meQueryOptions, enabled: showPostAs });
	const postableCharacters = showPostAs ? (charactersData?.characters ?? []) : [];
	const postableNpcs = showPostAs ? (charactersData?.npcs ?? []) : [];
	const npcLibrary = showPostAs && charactersData ? npcLibraryOf(charactersData) : null;

	const canSet = (permission: ForumPermission) =>
		permissions.includes(permission) || permissions.includes("forum_moderate");
	// The poll belongs to the thread, so it's set wherever the thread options are.
	const canAddPoll = showThreadOptions && canSet("forum_add_poll");
	const pollInvalid = canAddPoll && pollHasErrors(pollToSave);
	// The header names the tab showing under it. Without thread options the only
	// panel is Rolls and Decks.
	const optionsHeading =
		showThreadOptions && optionsState === "options"
			? "Thread Options"
			: showThreadOptions && optionsState === "poll"
				? "Poll"
				: "Rolls and Decks";

	// A new thread's options are the form's own; an edit follows the thread's.
	const formOptions = useStore(form.store, (state) => state.values.options);
	const attachmentOptions = showThreadOptions
		? formOptions
		: (threadOptions ?? { allow_rolls: false, allow_draws: false });
	const attachmentAccessNow: AttachmentAccess = canAddAttachments
		? attachmentAccess(attachmentOptions, permissions)
		: { rolls: false, draws: false };
	const { data: decksData } = useQuery({
		...forumDecksQueryOptions(forum.id),
		enabled: attachmentAccessNow.draws,
	});
	const decks = attachmentAccessNow.draws ? (decksData ?? []) : [];
	const attachmentRowErrors = attachmentErrors(attachments, attachmentAccessNow, decks);
	const hasAttachmentUI =
		attachmentAccessNow.rolls || (attachmentAccessNow.draws && decks.length > 0);
	// A new thread's Rolls and Decks tab only shows once one of its options is on.
	const showAttachmentsTab =
		attachmentOptions.allow_rolls || attachmentOptions.allow_draws;
	const rollHighlight = useSheetRollTarget({
		enabled: acceptSheetRolls,
		attachments,
		onAttachmentsChange: setAttachments,
		blockedReason: rollsBlockedReason(
			attachmentOptions,
			permissions,
			'Turn on "Allow adding rolls to posts" under Options to add rolls.',
		),
		reveal: () => setOptionsState("dice_decks"),
	});

	// Inline JSX rather than components: a component defined in this body would be
	// a new type every render and remount (losing focus) on each keystroke.
	const optionsPanel = (
		<div>
			{optionCheckboxes
				.filter(({ permission }) => canSet(permission))
				.map(({ name, label }) => (
					<form.Field key={name} name={name}>
						{(field) => (
							<div className={styles["option-checkbox"]}>
								<Checkbox
									id={field.name}
									name={field.name}
									checked={field.state.value}
									onChange={(checked) => {
										field.handleChange(checked);
										if (checked) return;
										if (name === "options.allow_rolls")
											setAttachments((current) => ({ ...current, rolls: [] }));
										if (name === "options.allow_draws")
											setAttachments((current) => ({ ...current, draws: [] }));
									}}
								/>
								<label htmlFor={field.name}>{label}</label>
							</div>
						)}
					</form.Field>
				))}
			{canSet("forum_moderate") && (
				<>
					<hr />
					<div className={styles["discord-webhook-wrapper"]}>
						<form.Field name="options.discord_webhook">
							{(field) => (
								<>
									<label htmlFor={field.name}>Discord Webhook</label>
									<input
										type="text"
										id={field.name}
										name={field.name}
										value={field.state.value ?? ""}
										onBlur={field.handleBlur}
										onChange={(e) => field.handleChange(e.target.value)}
										autoComplete="off"
									/>
								</>
							)}
						</form.Field>
					</div>
				</>
			)}
		</div>
	);

	// Why the Rolls and Decks tab is empty, when it is.
	function attachmentsHint() {
		const canRoll =
			permissions.includes("forum_add_rolls") || permissions.includes("forum_moderate");
		const canDraw =
			permissions.includes("forum_add_draws") || permissions.includes("forum_moderate");
		if (!canRoll && !canDraw) return "You can't add rolls or draws in this forum.";
		if (!attachmentAccessNow.rolls && !attachmentAccessNow.draws)
			return 'Turn on "Allow adding rolls to posts" or "Allow adding draws to posts" under Options to add them.';
		return "There are no decks you can draw from here.";
	}

	return (
		<div id={pageId} className={styles["post-form"]}>
			{modal}
			<h1 className="headerbar" ref={hbMarginedHeader.ref}>
				{headerTitle}
				{headerSuffix && (
					<span className={styles["header-suffix"]}> - {headerSuffix}</span>
				)}
			</h1>
			<div
				className={styles["post-form-form-wrapper"]}
				style={{ marginInline: `${hbMarginedHeader.margin}px` }}
			>
				<Breadcrumbs forum={forum} />
				<div>
					Be sure to read and follow the{" "}
					<Link to="/community-guidelines">community guidelines</Link>.
				</div>

				{(apiErrors.length > 0 ||
					(showPollErrors && pollInvalid) ||
					(showAttachmentErrors && Object.keys(attachmentRowErrors).length > 0)) && (
					<div className="banner error-banner">
						<ul>
							{showPollErrors && pollInvalid && (
								<li>Fix the problems under Poll before posting.</li>
							)}
							{showAttachmentErrors && Object.keys(attachmentRowErrors).length > 0 && (
								<li>Fix the problems under Rolls and Decks before posting.</li>
							)}
							{apiErrors.map((error) => (
								<li key={error}>{error}</li>
							))}
						</ul>
					</div>
				)}

				<form
					id="post-form"
					onSubmit={(e) => {
						e.preventDefault();
						form.handleSubmit();
					}}
				>
					<form.Field
						name="title"
						validators={{
							onBlur: ({ value }) => titleError(value, TITLE_MAX_LENGTH),
						}}
					>
						{(field) => (
							<>
								<label htmlFor={field.name}>Title:</label>
								<div>
									<input
										id={field.name}
										name={field.name}
										type="text"
										maxLength={TITLE_MAX_LENGTH}
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(e) => field.handleChange(e.target.value)}
										className={clsx(
											styles["input-field"],
											field.state.meta.isValid ? "" : "field-invalid",
										)}
									/>
									{field.state.meta.errors[0] && (
										<div className="error" role="alert">
											<FieldError message={field.state.meta.errors[0]} />
										</div>
									)}
								</div>
							</>
						)}
					</form.Field>

					{showPostAs &&
						(postableCharacters.length > 0 ||
							postableNpcs.length > 0 ||
							npcLibrary !== null ||
							defaultPostedAs ||
							defaultPostedNpc) && (
							<form.Field name="postedAs">
								{(field) => (
									<>
										<span id="posted-as-label">Post as:</span>
										<PostAsPicker
											labelId="posted-as-label"
											characters={postableCharacters}
											npcs={postableNpcs}
											npcLibrary={npcLibrary}
											viewer={me}
											value={field.state.value}
											onChange={(value) => field.handleChange(value)}
											current={defaultPostedAs}
											currentNpc={defaultPostedNpc}
										/>
									</>
								)}
							</form.Field>
						)}

					{/* An empty message just keeps the submit button disabled (below); there's
					    nothing else on the field to explain. */}
					<form.Field name="body">
						{(field) => (
							<Editor
								id={field.name}
								value={field.state.value}
								onBlur={field.handleBlur}
								onChange={(value) => field.handleChange(value)}
								npcLibrary={npcLibrary}
								contentNpcs={defaultContentNpcs}
								contentMentions={defaultContentMentions}
								mentions
								pollAvailable={canAddPoll && pollToSave !== null}
							/>
						)}
					</form.Field>

					<form.Subscribe
						selector={(state) => state.canSubmit && !isContentEmpty(state.values.body)}
					>
						{(canSubmit) => (
							<div>
								{showMinorEdit && (
									<form.Field name="minorEdit">
										{(field) => (
											<div className={styles["option-checkbox"]}>
												<Checkbox
													id={field.name}
													checked={field.state.value}
													name={field.name}
													onChange={(checked) => field.handleChange(checked)}
												/>
												<label htmlFor={field.name}>This is a minor edit</label>
											</div>
										)}
									</form.Field>
								)}
								<button
									type="submit"
									name="submit"
									className="skew-btn"
									disabled={!canSubmit || isSubmitting}
								>
									{submitLabel}
								</button>
							</div>
						)}
					</form.Subscribe>
				</form>
			</div>

			{showThreadOptions && (
				<div className="controls-container">
					<div className="trapezoid">
						<button
							type="button"
							onClick={() => setOptionsState("options")}
							className={optionsState === "options" ? "current" : ""}
						>
							Options
						</button>
						{canAddPoll && (
							<button
								type="button"
								onClick={() => setOptionsState("poll")}
								className={optionsState === "poll" ? "current" : ""}
							>
								Poll
							</button>
						)}
						{showAttachmentsTab && (
							<button
								type="button"
								onClick={() => setOptionsState("dice_decks")}
								className={optionsState === "dice_decks" ? "current" : ""}
							>
								Rolls and Decks
							</button>
						)}
					</div>
				</div>
			)}
			{(showThreadOptions || hasAttachmentUI) && (
				<>
					<h2 className="headerbar hb-dark has-topper" ref={hbMarginedOptions.ref}>
						{optionsHeading}
					</h2>
					<div
						className={styles["thread-options"]}
						style={{ marginInline: `${hbMarginedOptions.margin}px` }}
					>
						{optionsState === "options" && optionsPanel}
						{optionsState === "poll" && canAddPoll && (
							<PollEditor value={poll} onChange={setPoll} showErrors={showPollErrors} />
						)}
						{optionsState === "dice_decks" &&
							showAttachmentsTab &&
							(hasAttachmentUI ? (
								<PostAttachmentsEditor
									value={attachments}
									onChange={setAttachments}
									access={attachmentAccessNow}
									decks={decks}
									showErrors={showAttachmentErrors}
									highlight={rollHighlight}
								/>
							) : (
								<div>{attachmentsHint()}</div>
							))}
					</div>
				</>
			)}
			{/* Belongs with Rolls and Decks; that's always the tab on a reply. Once
			    the thread's roll and draw options are off there's no such tab, but the
			    rolls already posted still need it. */}
			{existingRolls.length > 0 &&
				(optionsState === "dice_decks" || !showAttachmentsTab) && (
					<>
						<h2 className="headerbar hb-dark has-topper" ref={hbMarginedVisibility.ref}>
							Roll Visibility
						</h2>
						<div style={{ marginInline: `${hbMarginedVisibility.margin}px` }}>
							<RollVisibilityEditor
								rolls={existingRolls}
								value={rollVisibility}
								onChange={setRollVisibility}
							/>
						</div>
					</>
				)}
		</div>
	);
}
