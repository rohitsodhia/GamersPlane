import {
	useMutation,
	useQuery,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import {
	createFileRoute,
	Link,
	redirect,
	useNavigate,
	useRouter,
} from "@tanstack/react-router";
import clsx from "clsx";
import { useState } from "react";
import { DismissibleBanner } from "#/components/DismissibleBanner";
import { FadeOut } from "#/components/FadeOut";
import { Select } from "#/components/Select";
import { ApiError } from "#/lib/api";
import { redirectToLoginOnAuthFailure } from "#/lib/auth-route";
import { systemLogoUrl } from "#/lib/logos";
import { notFoundOnMissing, requirePositiveId } from "#/lib/not-found-route";
import { pageTitle } from "#/lib/page-title";
import { useFlash } from "#/lib/use-flash";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	type CharacterType,
	characterQueryOptions,
	characterTemplateMovesQueryOptions,
	moveCharacterTemplate,
	updateCharacter,
} from "#/queries/character";
import { meQueryOptions } from "#/queries/me";
import { copySheetTemplate, restoreSheetTemplate } from "#/queries/sheetTemplate";
import { useGameBarGame } from "#/stores/game-bar";
import { SheetRenderer } from "../sheet-templates/-components/SheetRenderer";
import {
	SheetValuesProvider,
	useSheetStore,
} from "../sheet-templates/-components/sheet-values";
import type { SheetSchema } from "../sheet-templates/-components/types";
import AvatarPopover from "./-avatar-popover";
import styles from "./character.module.css";

const TYPE_OPTIONS: { id: CharacterType; name: string }[] = [
	{ id: "pc", name: "PC" },
	{ id: "npc", name: "NPC" },
];

export const Route = createFileRoute("/characters/$characterId/edit")({
	params: {
		parse: (params) => ({ characterId: Number(params.characterId) }),
	},
	beforeLoad: ({ params }) => requirePositiveId(params.characterId),
	loader: async ({ context, params, location }) => {
		const character = await notFoundOnMissing(
			redirectToLoginOnAuthFailure(
				context.queryClient.ensureQueryData(characterQueryOptions(params.characterId)),
				location,
			),
		);
		const me = await context.queryClient.ensureQueryData(meQueryOptions);
		if (character.user_id !== me.id) {
			throw redirect({ to: "/403", replace: true });
		}
		context.queryClient.prefetchQuery(
			characterTemplateMovesQueryOptions(params.characterId),
		);
		return { title: `Edit: ${character.name ?? character.label}` };
	},
	head: ({ loaderData }) => pageTitle(loaderData?.title),
	component: RouteComponent,
});

function RouteComponent() {
	const { characterId } = Route.useParams();
	const { data: character } = useSuspenseQuery(characterQueryOptions(characterId));
	const { sheet_template: template } = character;
	useGameBarGame(character.game_id);
	const primaryAvatar = character.avatars.find((avatar) => avatar.is_primary);

	const { data: me } = useSuspenseQuery(meQueryOptions);
	const queryClient = useQueryClient();

	const [label, setLabel] = useState(character.label);
	const [type, setType] = useState<CharacterType>(character.type);

	// Your own deleted template is restored rather than copied. Copying is for a
	// template you can't maintain yourself: someone else's, even once they've
	// deleted it (the API lets you copy it since you have a character on it).
	const ownsTemplate = template.creator.id === me.id;
	const canRestoreTemplate = character.template_deleted && ownsTemplate;
	const canCopyTemplate = !ownsTemplate;
	const copyMutation = useMutation({
		// The version this character is pinned to, so the copy matches it.
		mutationFn: () =>
			copySheetTemplate(character.sheet_template_id, character.version_number),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates"] });
		},
	});
	const restoreMutation = useMutation({
		mutationFn: () => restoreSheetTemplate(character.sheet_template_id),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sheetTemplates"] });
			queryClient.invalidateQueries({ queryKey: ["sheetTemplate"] });
			// Clears `template_deleted`, which hides the notice and the button.
			queryClient.invalidateQueries({
				queryKey: characterQueryOptions(characterId).queryKey,
			});
		},
	});
	// Copying a deleted template publishes the copy, so the characters on the
	// copied version can be offered the move to it.
	const [declinedMoveToCopy, setDeclinedMoveToCopy] = useState(false);
	const moveToCopyMutation = useMutation({
		mutationFn: (copy: { id: number; characters: { id: number }[] }) =>
			moveCharacterTemplate({
				character_ids: copy.characters.map((movable) => movable.id),
				sheet_template_id: copy.id,
				version: 1,
			}),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["character"] });
			queryClient.invalidateQueries({ queryKey: ["characters"] });
		},
	});
	const templateActionError =
		copyMutation.error ?? restoreMutation.error ?? moveToCopyMutation.error;

	// Upgrades: the current version, then every newer one, oldest first.
	const { data: templateMoves } = useQuery(
		characterTemplateMovesQueryOptions(characterId),
	);
	const upgrades = templateMoves?.versions ?? [];
	const versionOptions = [
		{
			id: String(character.version_number),
			name: `v${character.version_number} (current)`,
		},
		...[...upgrades]
			.reverse()
			.map((version) => ({ id: String(version.number), name: `v${version.number}` })),
	];
	const [selectedVersion, setSelectedVersion] = useState(
		String(character.version_number),
	);
	const navigate = useNavigate();

	const hbMargined = useHbMargined<HTMLHeadingElement>();

	// Remount when switching characters so the value store re-seeds from the
	// newly loaded `values`.
	return (
		<div className={styles["character-sheet"]}>
			<h1 className="headerbar" ref={hbMargined.ref}>
				{character.name ?? character.label}
			</h1>
			<div className={clsx("controls-container", styles["top-links"])}>
				<div
					className="trapezoid red-trapezoid upside-down"
					style={{ marginRight: hbMargined.margin }}
				>
					<Link to="/characters/$characterId" params={{ characterId }}>
						Back to Character
					</Link>
					{canRestoreTemplate ? (
						<button
							type="button"
							onClick={() => restoreMutation.mutate()}
							disabled={restoreMutation.isPending}
						>
							Restore Template
						</button>
					) : canCopyTemplate ? (
						<button
							type="button"
							onClick={() => copyMutation.mutate()}
							disabled={copyMutation.isPending}
						>
							Copy Template
						</button>
					) : null}
				</div>
			</div>

			{copyMutation.isSuccess ? (
				copyMutation.data.characters.length > 0 &&
				!declinedMoveToCopy &&
				!moveToCopyMutation.isSuccess ? (
					<div className={clsx("banner success-banner", styles["move-prompt"])}>
						<p>
							Template copied. Move{" "}
							{new Intl.ListFormat("en").format(
								copyMutation.data.characters.map((movable) => movable.label),
							)}{" "}
							to the copy?
						</p>
						<button
							type="button"
							className="skew-btn"
							onClick={() => moveToCopyMutation.mutate(copyMutation.data)}
							disabled={moveToCopyMutation.isPending}
						>
							Move
						</button>
						<button
							type="button"
							className="skew-btn"
							onClick={() => setDeclinedMoveToCopy(true)}
							disabled={moveToCopyMutation.isPending}
						>
							Not Now
						</button>
					</div>
				) : (
					<p className="banner success-banner">
						{moveToCopyMutation.isSuccess
							? "Moved to the copy."
							: copyMutation.data.characters.length > 0
								? "Template copied."
								: "Template copied as a draft."}{" "}
						<Link
							to="/characters/sheet-templates/$templateId"
							params={{ templateId: copyMutation.data.id }}
						>
							Open the copy
						</Link>
					</p>
				)
			) : null}
			{restoreMutation.isSuccess ? (
				<p className="banner success-banner">Template restored.</p>
			) : null}
			{templateActionError ? (
				<p className="banner error-banner">
					{templateActionError instanceof ApiError
						? templateActionError.errors.map((err) => err.detail).join(" ")
						: "Something went wrong. Please try again."}
				</p>
			) : null}

			{character.template_deleted ? (
				<DismissibleBanner
					storageKey={`deleted-sheet:${characterId}`}
					className="warning-banner"
				>
					{canRestoreTemplate
						? "You deleted the template this character was built on. You can restore it if you would like to use it again."
						: "The template this character was built on has been deleted. You can copy it if you would like to make updates."}
				</DismissibleBanner>
			) : null}

			{template.system.has_logo && (
				<div className={styles["sheet-logo"]}>
					<img
						src={systemLogoUrl(template.system.id)}
						alt={template.system.name}
						title={template.system.name}
					/>
				</div>
			)}

			<div className={styles["template-details"]}>
				<div>
					<span className={styles["detail-label"]}>Template</span>
					<span>
						{character.template_deleted ? (
							template.name
						) : (
							<Link
								to="/characters/sheet-templates/$templateId"
								params={{ templateId: template.id }}
							>
								{template.name}
							</Link>
						)}
						{ownsTemplate ? null : (
							<>
								{" "}
								by{" "}
								<Link to="/user/$userId" params={{ userId: template.creator.id }}>
									{template.creator.username}
								</Link>
							</>
						)}
						{templateMoves && templateMoves.copies.length > 0 ? (
							<>
								{" "}
								(
								<Link
									to="/characters/$characterId/change-template"
									params={{ characterId }}
								>
									Change Template
								</Link>
								)
							</>
						) : null}
					</span>
				</div>
				<div>
					<span id="template-version-label" className={styles["detail-label"]}>
						Version
					</span>
					{upgrades.length > 0 ? (
						<>
							<Select
								id="template-version"
								name="template_version"
								ariaLabelledBy="template-version-label"
								items={versionOptions}
								getId={(option) => option.id}
								getLabel={(option) => option.name}
								selectedId={selectedVersion}
								onChange={setSelectedVersion}
							/>
							<button
								type="button"
								className="skew-btn"
								disabled={selectedVersion === String(character.version_number)}
								onClick={() =>
									navigate({
										to: "/characters/$characterId/sheet-preview",
										params: { characterId },
										search: { template: template.id, version: Number(selectedVersion) },
									})
								}
							>
								Upgrade
							</button>
						</>
					) : (
						<span>v{character.version_number}</span>
					)}
				</div>
			</div>

			<div className={styles["character-details"]}>
				<div className={styles["character-meta"]}>
					<div>
						<label htmlFor="character-label">Label</label>
						<input
							id="character-label"
							name="character_label"
							type="text"
							value={label}
							onChange={(e) => setLabel(e.target.value)}
						/>
					</div>
					<div>
						<span id="character-type-label">Type</span>
						<Select
							id="character-type"
							name="character_type"
							ariaLabelledBy="character-type-label"
							items={TYPE_OPTIONS}
							getId={(option) => option.id}
							getLabel={(option) => option.name}
							selectedId={type}
							onChange={(id) => setType(id as CharacterType)}
						/>
					</div>
				</div>

				<div>
					<button type="button" popoverTarget="character-avatar-popover">
						Edit Avatar
					</button>{" "}
					(Avatar Set:{" "}
					{primaryAvatar ? (
						<img
							src="/images/icons/green_check.png"
							title="Avatar set"
							alt="Avatar set"
						/>
					) : (
						<img
							src="/images/icons/cross.png"
							title="No avatar set"
							alt="No avatar set"
						/>
					)}
					)
				</div>
			</div>
			<AvatarPopover
				id="character-avatar-popover"
				characterId={characterId}
				avatars={character.avatars}
			/>
			<SheetValuesProvider
				key={characterId}
				mode="edit"
				initialValues={character.values ?? {}}
				systemId={template.system.id}
			>
				<CharacterSheetForm
					characterId={characterId}
					schema={character.layout}
					label={label}
					type={type}
				/>
			</SheetValuesProvider>
		</div>
	);
}

function CharacterSheetForm({
	characterId,
	schema,
	label,
	type,
}: {
	characterId: number;
	schema: SheetSchema;
	label: string;
	type: CharacterType;
}) {
	const store = useSheetStore();
	const queryClient = useQueryClient();
	const router = useRouter();
	const [apiErrors, setApiErrors] = useState<string[]>([]);
	const [saved, flashSaved] = useFlash();

	const mutation = useMutation({
		mutationFn: (values: ReturnType<typeof store.snapshot>) =>
			updateCharacter(characterId, { label, type, values }),
		onSuccess: (character) => {
			queryClient.setQueryData(characterQueryOptions(characterId).queryKey, character);
			router.invalidate();
			flashSaved();
		},
	});

	return (
		<form
			onSubmit={async (e) => {
				e.preventDefault();
				setApiErrors([]);
				try {
					await mutation.mutateAsync(store.snapshot());
				} catch (exception) {
					if (!(exception instanceof ApiError)) {
						setApiErrors(["Something went wrong. Please try again."]);
						return;
					}
					setApiErrors(
						exception.errors.map((err) => {
							if (err.code !== "validation_error") {
								return err.detail;
							}
							// The values check names server-minted ids, which mean
							// nothing to a player. It only fails when this form is
							// out of step with the character's template version, so the
							// raw detail goes to the console for bug reports.
							console.error(err.detail);
							return "This sheet couldn't be saved because it doesn't match the character's template version. Reload the page and try again; if it keeps happening, please report it.";
						}),
					);
				}
			}}
		>
			<SheetRenderer schema={schema} />

			{apiErrors.length > 0 && (
				<div className="banner error-banner">
					<ul>
						{apiErrors.map((error) => (
							<li key={error}>{error}</li>
						))}
					</ul>
				</div>
			)}

			<div className={styles["btn-wrapper"]}>
				<button type="submit" className="skew-btn" disabled={mutation.isPending}>
					{mutation.isPending ? "Saving…" : "Save"}
				</button>
				<FadeOut active={saved}>Saved</FadeOut>
			</div>
		</form>
	);
}
