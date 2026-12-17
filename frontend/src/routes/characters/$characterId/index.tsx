import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import clsx from "clsx";
import { DismissibleBanner } from "#/components/DismissibleBanner";
import { ReportLink } from "#/components/ReportLink";
import { redirectToLoginOnAuthFailure } from "#/lib/auth-route";
import { systemLogoUrl } from "#/lib/logos";
import {
	forbiddenOnDenied,
	notFoundOnMissing,
	requirePositiveId,
} from "#/lib/not-found-route";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { useLiveSave } from "#/lib/use-live-save";
import {
	characterQueryOptions,
	characterSheetMovesQueryOptions,
} from "#/queries/character";
import { meQueryOptions } from "#/queries/me";
import { useGameBarGame } from "#/stores/game-bar";
import { SheetRenderer } from "../sheets/-components/SheetRenderer";
import { SheetValuesProvider } from "../sheets/-components/sheet-values";
import styles from "./character.module.css";

export const Route = createFileRoute("/characters/$characterId/")({
	params: {
		parse: (params) => ({ characterId: Number(params.characterId) }),
	},
	beforeLoad: ({ params }) => requirePositiveId(params.characterId),
	loader: async ({ context, params, location }) => {
		// Who may view is the API's call: the owner, anyone for a library
		// character, and the GMs of the game it's submitted to.
		const character = await forbiddenOnDenied(
			notFoundOnMissing(
				redirectToLoginOnAuthFailure(
					context.queryClient.ensureQueryData(
						characterQueryOptions(params.characterId),
					),
					location,
				),
			),
		);
		await context.queryClient.ensureQueryData(meQueryOptions);
		return { title: character.name ?? character.label };
	},
	head: ({ loaderData }) => pageTitle(loaderData?.title),
	component: RouteComponent,
});

function RouteComponent() {
	const { characterId } = Route.useParams();
	const { data: character } = useSuspenseQuery(characterQueryOptions(characterId));
	const { character_sheet: sheet } = character;
	useGameBarGame(character.game_id);
	const onLiveSave = useLiveSave(characterId);

	const { data: me } = useSuspenseQuery(meQueryOptions);
	const isOwner = character.user_id === me.id;
	const { data: sheetMoves } = useQuery({
		...characterSheetMovesQueryOptions(characterId),
		enabled: isOwner,
	});
	// The page doesn't show the avatars themselves, so only the primary one (the one
	// posts use) is offered for reporting.
	const reportableAvatar =
		character.avatars.find((avatar) => avatar.is_primary) ?? character.avatars[0];
	const latestUpgrade = sheetMoves?.versions[0]?.number;

	const hbMargined = useHbMargined<HTMLHeadingElement>();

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
					{isOwner && (
						<Link to="/characters/$characterId/edit" params={{ characterId }}>
							Edit
						</Link>
					)}
					<button type="button">
						<img
							src="/images/icons/bookmark_off.png"
							title="Favorite Character"
							alt="Favorite Character"
						/>
					</button>
				</div>
			</div>

			{character.sheet_deleted ? (
				<DismissibleBanner
					storageKey={`deleted-sheet:${characterId}`}
					className="warning-banner"
				>
					The sheet this character was built on has been deleted.
				</DismissibleBanner>
			) : null}
			{latestUpgrade !== undefined ? (
				// Keyed by the newest version, so publishing another brings it back.
				<DismissibleBanner storageKey={`sheet-upgrade:${characterId}:${latestUpgrade}`}>
					A newer version of this character's sheet is available (v{latestUpgrade}). You
					can upgrade from the{" "}
					<Link to="/characters/$characterId/edit" params={{ characterId }}>
						edit page
					</Link>
					.
				</DismissibleBanner>
			) : null}

			{sheet.system.has_logo && (
				<div className={styles["sheet-logo"]}>
					<img
						src={systemLogoUrl(sheet.system.id)}
						alt={sheet.system.name}
						title={sheet.system.name}
					/>
				</div>
			)}

			<div className={styles["character-meta"]}>
				<div>
					<span>Label</span>
					<span>{character.label}</span>
				</div>
				<div>
					<span>Type</span>
					<span>{character.type.toLocaleUpperCase()}</span>
				</div>
				{!isOwner && (
					<div>
						<ReportLink
							targetType="character"
							targetId={character.id}
							targetLabel="this character"
						>
							Report character
						</ReportLink>
					</div>
				)}
				{!isOwner && reportableAvatar && (
					<div>
						<ReportLink
							targetType="character_avatar"
							targetId={reportableAvatar.id}
							targetLabel="this character's avatar"
						>
							Report avatar
						</ReportLink>
					</div>
				)}
			</div>

			<SheetValuesProvider
				key={characterId}
				mode="display"
				initialValues={character.values ?? {}}
				onLiveSave={onLiveSave}
				canEditLive={character.can_edit_live}
			>
				<SheetRenderer schema={character.layout} />
			</SheetValuesProvider>
		</div>
	);
}
