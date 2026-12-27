import {
	useMutation,
	useQuery,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { type CSSProperties, useState } from "react";
import { Button } from "react-aria-components";
import { ActionsMenu, type MenuAction } from "#/components/ActionsMenu";
import { ComboBox } from "#/components/ComboBox";
import { ConfirmDialog } from "#/components/ConfirmDialog";
import GMBadge from "#/components/GMBadge";
import { characterDisplayName, ownerLabelHint } from "#/components/game-bar";
import { QuickNpcList } from "#/components/QuickNpcList";
import { ReportLink } from "#/components/ReportLink";
import { TiptapContent } from "#/components/TiptapContent";
import { UserAutocomplete } from "#/components/UserAutocomplete";
import { ApiError } from "#/lib/api";
import { formatDate } from "#/lib/format-date";
import { pageHead } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { myCharactersQueryOptions } from "#/queries/character";
import { deckTypesQueryOptions } from "#/queries/deckTypes";
import {
	acceptGm,
	acceptInvite,
	acceptTransfer,
	applyToGame,
	approveCharacter,
	approvePlayer,
	cancelGmInvite,
	cancelTransferGm,
	decksQueryOptions,
	declineGm,
	declineTransfer,
	deleteDeck,
	deletePlayer,
	favoriteGame,
	type GamePlayer,
	type GamePlayerCharacter,
	gameDetailsQueryOptions,
	inviteGm,
	invitePlayer,
	offerTransferGm,
	removeCharacter,
	removeGm,
	shuffleDeck,
	submitCharacter,
	toggleGameFlag,
	toggleRetireGame,
} from "#/queries/game";
import { meNotificationsQueryOptions, meQueryOptions } from "#/queries/me";
import { systemsQueryOptions } from "#/queries/systems";
import { searchUserByUsername } from "#/queries/users";
import { useAuthStore } from "#/stores/auth";
import { useGameBarGame } from "#/stores/game-bar";
import DeckFormPopover from "./-deck-form-popover";
import { DetailRow, systemName } from "./-details";
import PrivateGamePage from "./-private-game";
import styles from "./index.module.css";

export const Route = createFileRoute("/games/$gameId/")({
	params: {
		parse: (params) => ({ gameId: Number(params.gameId) }),
	},
	beforeLoad: ({ params }) => {
		if (!Number.isInteger(params.gameId) || params.gameId < 1) throw notFound();
	},
	loader: async ({ context, params }) => {
		try {
			const [game] = await Promise.all([
				context.queryClient.ensureQueryData(gameDetailsQueryOptions(params.gameId)),
				context.queryClient.ensureQueryData(systemsQueryOptions({ basic: true })),
			]);
			return { title: game.title, description: game.summary };
		} catch {
			throw notFound();
		}
	},
	head: ({ loaderData }) => pageHead(loaderData?.title, loaderData?.description),
	component: RouteComponent,
});

type RightPanel =
	| "closed"
	| "loginRequired"
	| "full"
	| "canApply"
	| "awaitingApproval"
	| "invited"
	| "submitCharacter"
	| null;

// One panel at a time; the viewer's own status (invited, awaiting approval, in
// game) outranks game state (closed, full).
function getRightPanel(args: {
	retired: string | null;
	viewerGameStatus: "invited" | "inGame" | "none";
	approved: boolean;
	pendingApplication: boolean;
	status: "open" | "closed";
	loggedIn: boolean;
	full: boolean;
}): RightPanel {
	if (args.retired) return null;
	if (args.viewerGameStatus === "invited") return "invited";
	if (args.viewerGameStatus === "inGame") {
		return args.approved ? "submitCharacter" : "awaitingApproval";
	}
	if (args.pendingApplication) return "awaitingApproval";
	if (args.status !== "open") return "closed";
	if (!args.loggedIn) return "loginRequired";
	if (args.full) return "full";
	return "canApply";
}

function RouteComponent() {
	const { gameId } = Route.useParams();
	const { data: game } = useSuspenseQuery(gameDetailsQueryOptions(gameId));
	const { data: systems } = useSuspenseQuery(systemsQueryOptions({ basic: true }));
	const token = useAuthStore((state) => state.token);
	const { data: me } = useQuery({ ...meQueryOptions, enabled: !!token });

	return game.can_view ? (
		<GameDetailsPage gameId={gameId} />
	) : (
		<PrivateGamePage game={game} systems={systems} loggedIn={!!me} />
	);
}

function GameDetailsPage({ gameId }: { gameId: number }) {
	const queryClient = useQueryClient();
	// The header bell is derived from game state, so refresh it after any change
	// to applicants, invites, characters, or the game's retired flag.
	const refreshNotifications = () =>
		queryClient.invalidateQueries({
			queryKey: meNotificationsQueryOptions.queryKey,
		});
	const { data: game } = useSuspenseQuery(gameDetailsQueryOptions(gameId));
	useGameBarGame(gameId);
	const { data: systems } = useSuspenseQuery(systemsQueryOptions({ basic: true }));
	const token = useAuthStore((state) => state.token);
	const { data: me } = useQuery({ ...meQueryOptions, enabled: !!token });
	const loggedIn = !!me;

	const hbMarginedH1 = useHbMargined<HTMLHeadingElement>();
	const hbMarginedH2 = useHbMargined<HTMLHeadingElement>();

	// --- Everything below this point that mutates state is a UI-only mock
	// unless otherwise noted: the backend only exposes a handful of endpoints
	// today. Each remaining mock action is marked with a TODO pointing at the
	// endpoint it's standing in for, and none of it persists past a page
	// refresh.

	const [favorited, setFavorited] = useState(game.favorited);
	const favoriteMutation = useMutation({
		mutationFn: () => favoriteGame(gameId),
		onSuccess: (data) => setFavorited(data.favorite),
	});

	const [status, setStatus] = useState(game.status);
	const toggleStatusMutation = useMutation({
		mutationFn: () => toggleGameFlag(gameId, "status"),
		onSuccess: () => setStatus((s) => (s === "open" ? "closed" : "open")),
	});

	const [isPublic, setIsPublic] = useState(game.public);
	const togglePublicMutation = useMutation({
		mutationFn: () => toggleGameFlag(gameId, "public"),
		onSuccess: () => setIsPublic((p) => !p),
	});

	const [retired, setRetired] = useState(game.retired);
	const [displayRetireConfirm, setDisplayRetireConfirm] = useState(false);
	const [retireError, setRetireError] = useState<string | null>(null);
	const toggleRetireMutation = useMutation({
		mutationFn: () => toggleRetireGame(gameId),
		onSuccess: () => {
			setRetired((r) => (r ? null : new Date().toISOString()));
			setDisplayRetireConfirm(false);
			refreshNotifications();
		},
		onError: () => setRetireError("Failed to update retired status"),
	});

	// TODO: local copy of the player list so the mock GM actions below (remove,
	// toggle GM, approve, reject, leave) can be demoed without a real endpoint.
	const [players, setPlayers] = useState<GamePlayer[]>(game.players);

	// Tracked separately from `players` because the backend excludes the
	// viewer's own non-accepted row from that list unless they're the GM
	// (see game.viewer_state) — this is the only reliable source for the
	// viewer's own applied/invited state.
	const [viewerPlayerState, setViewerPlayerState] = useState(game.viewer_state);

	const [applyError, setApplyError] = useState<string | null>(null);
	const applyMutation = useMutation({
		mutationFn: () => applyToGame(gameId),
		onSuccess: () => {
			setViewerPlayerState("applied");
			refreshNotifications();
		},
		onError: (error: unknown) => {
			if (error instanceof ApiError && error.errors[0]?.detail) {
				setApplyError(error.errors[0].detail);
			} else {
				setApplyError("Failed to apply to game");
			}
		},
	});

	const [inviteUsername, setInviteUsername] = useState("");
	// UserAutocomplete owns its text, so remounting is how a successful invite clears it.
	const [inviteResetKey, setInviteResetKey] = useState(0);
	const [inviteError, setInviteError] = useState<string | null>(null);
	const inviteMutation = useMutation({
		mutationFn: async (username: string) => {
			const user = await searchUserByUsername(username);
			if (!user)
				throw new ApiError(404, [{ code: "not_found", detail: "Invalid user" }]);
			await invitePlayer(gameId, username);
			return user;
		},
		onSuccess: (user) => {
			setPlayers((prev) => [
				...prev,
				{
					id: user.id,
					username: user.username,
					is_gm: false,
					gm_invited: false,
					gm_transfer_offered: false,
					state: "invited",
					characters: [],
				},
			]);
			setInviteUsername("");
			setInviteResetKey((key) => key + 1);
		},
		onError: (error: unknown) => {
			if (error instanceof ApiError && error.errors[0]?.detail) {
				setInviteError(error.errors[0].detail);
			} else {
				setInviteError("Failed to invite player");
			}
		},
	});

	const [deletePlayerError, setDeletePlayerError] = useState<string | null>(null);
	const deletePlayerMutation = useMutation({
		mutationFn: (userId: number) => deletePlayer(gameId, userId),
		onSuccess: (_data, userId) => {
			setPlayers((prev) => prev.filter((player) => player.id !== userId));
			if (userId === me?.id) {
				setViewerPlayerState(null);
				// Leaving a private game takes away the right to see this page.
				queryClient.invalidateQueries({
					queryKey: gameDetailsQueryOptions(gameId).queryKey,
				});
			}
			refreshNotifications();
		},
		onError: () => setDeletePlayerError("Failed to remove player"),
	});

	const [approvePlayerError, setApprovePlayerError] = useState<string | null>(null);
	const approvePlayerMutation = useMutation({
		mutationFn: (userId: number) => approvePlayer(gameId, userId),
		onSuccess: (_data, userId) => {
			setPlayers((prev) =>
				prev.map((player) =>
					player.id === userId ? { ...player, state: "accepted" } : player,
				),
			);
			refreshNotifications();
		},
		onError: () => setApprovePlayerError("Failed to approve player"),
	});

	const [shuffleDeckError, setShuffleDeckError] = useState<string | null>(null);
	const shuffleDeckMutation = useMutation({
		mutationFn: (deckId: number) => shuffleDeck(gameId, deckId),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: ["decks", gameId] }),
		onError: () => setShuffleDeckError("Failed to shuffle deck"),
	});

	const [deleteDeckError, setDeleteDeckError] = useState<string | null>(null);
	const deleteDeckMutation = useMutation({
		mutationFn: (deckId: number) => deleteDeck(gameId, deckId),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: ["decks", gameId] }),
		onError: () => setDeleteDeckError("Failed to delete deck"),
	});

	const [gmError, setGmError] = useState<string | null>(null);
	const updatePlayer = (userId: number, changes: Partial<GamePlayer>) =>
		setPlayers((prev) =>
			prev.map((player) => (player.id === userId ? { ...player, ...changes } : player)),
		);
	const gmMutationOptions = (fallback: string) => ({
		onMutate: () => setGmError(null),
		onError: (error: unknown) =>
			setGmError(
				error instanceof ApiError && error.errors[0]?.detail
					? error.errors[0].detail
					: fallback,
			),
	});
	const inviteGmMutation = useMutation({
		mutationFn: (userId: number) => inviteGm(gameId, userId),
		onSuccess: (_data, userId) => {
			updatePlayer(userId, { gm_invited: true });
			refreshNotifications();
		},
		...gmMutationOptions("Failed to send the co-GM request"),
	});
	const cancelGmInviteMutation = useMutation({
		mutationFn: (userId: number) => cancelGmInvite(gameId, userId),
		onSuccess: (_data, userId) => {
			updatePlayer(userId, { gm_invited: false });
			refreshNotifications();
		},
		...gmMutationOptions("Failed to cancel the co-GM request"),
	});
	const removeGmMutation = useMutation({
		mutationFn: (userId: number) => removeGm(gameId, userId),
		onSuccess: (_data, userId) => {
			updatePlayer(userId, { is_gm: false, gm_transfer_offered: false });
			refreshNotifications();
		},
		...gmMutationOptions("Failed to remove GM"),
	});
	const [transferTarget, setTransferTarget] = useState<GamePlayer | null>(null);
	const offerTransferMutation = useMutation({
		mutationFn: (target: GamePlayer) => offerTransferGm(gameId, target.id),
		onSuccess: (_data, target) => {
			updatePlayer(target.id, { gm_transfer_offered: true });
			refreshNotifications();
		},
		...gmMutationOptions("Failed to send the primary GM transfer request"),
	});
	const cancelTransferMutation = useMutation({
		mutationFn: (userId: number) => cancelTransferGm(gameId, userId),
		onSuccess: (_data, userId) => {
			updatePlayer(userId, { gm_transfer_offered: false });
			refreshNotifications();
		},
		...gmMutationOptions("Failed to cancel the primary GM transfer request"),
	});
	const acceptTransferMutation = useMutation({
		mutationFn: () => acceptTransfer(gameId),
		onSuccess: async () => {
			// What the new primary GM can see differs from what a co-GM sees,
			// so replace the local copies of the game's data instead of patching.
			const fresh = await queryClient.fetchQuery({
				...gameDetailsQueryOptions(gameId),
				staleTime: 0,
			});
			setPlayers(fresh.players);
			setViewerPlayerState(fresh.viewer_state);
			queryClient.invalidateQueries({ queryKey: ["games", "mine"] });
			refreshNotifications();
		},
		...gmMutationOptions("Failed to accept the primary GM transfer"),
	});
	const declineTransferMutation = useMutation({
		mutationFn: () => declineTransfer(gameId),
		onSuccess: () => {
			if (me) updatePlayer(me.id, { gm_transfer_offered: false });
			refreshNotifications();
		},
		...gmMutationOptions("Failed to decline the primary GM transfer"),
	});
	const acceptGmMutation = useMutation({
		mutationFn: () => acceptGm(gameId),
		onSuccess: () => {
			if (me) updatePlayer(me.id, { is_gm: true, gm_invited: false });
			refreshNotifications();
		},
		...gmMutationOptions("Failed to accept the co-GM request"),
	});
	const declineGmMutation = useMutation({
		mutationFn: () => declineGm(gameId),
		onSuccess: () => {
			if (me) updatePlayer(me.id, { gm_invited: false });
			refreshNotifications();
		},
		...gmMutationOptions("Failed to decline the co-GM request"),
	});
	const gmRequestPending =
		inviteGmMutation.isPending ||
		cancelGmInviteMutation.isPending ||
		removeGmMutation.isPending ||
		offerTransferMutation.isPending ||
		cancelTransferMutation.isPending ||
		acceptTransferMutation.isPending ||
		declineTransferMutation.isPending ||
		acceptGmMutation.isPending ||
		declineGmMutation.isPending;

	const isPrimaryGM = me?.id === game.gm.id;
	const pendingTransferPlayer = players.find((player) => player.gm_transfer_offered);
	const viewerPlayer = me ? players.find((player) => player.id === me.id) : undefined;
	const isGM = viewerPlayer?.is_gm ?? false;
	const inGame = !!viewerPlayer;
	const approved = viewerPlayer?.state === "accepted";

	const { data: decks = [] } = useQuery({
		...decksQueryOptions(gameId),
		enabled: loggedIn,
	});
	const { data: deckTypes = [] } = useQuery({
		...deckTypesQueryOptions,
		enabled: isGM,
	});

	const acceptedPlayers = players.filter((player) => player.state === "accepted");
	const playersInGame = [
		...acceptedPlayers.filter((player) => player.id === game.gm.id),
		...acceptedPlayers.filter((player) => player.id !== game.gm.id),
	];
	// The primary GM doesn't take up one of the game's player slots.
	const playerCount = playersInGame.filter((player) => player.id !== game.gm.id).length;
	const playersInvited = players.filter((player) => player.state === "invited");
	const pendingInvite = viewerPlayerState === "invited";
	const pendingApplication = viewerPlayerState === "applied";
	const playersAwaitingApproval = players.filter(
		(player) => player.state === "applied",
	);
	const viewerGameStatus: "invited" | "inGame" | "none" = pendingInvite
		? "invited"
		: inGame
			? "inGame"
			: "none";
	const rightPanel = getRightPanel({
		retired,
		viewerGameStatus,
		approved,
		pendingApplication,
		status,
		loggedIn,
		full: game.num_players <= playerCount,
	});

	// Only approved characters fill a player's slots, and GMs have no limit.
	const approvedCharacterCount =
		viewerPlayer?.characters.filter((character) => character.approved).length ?? 0;
	const atCharacterLimit = !isGM && approvedCharacterCount >= game.chars_per_player;

	const { data: submittableData, isError: submittableError } = useQuery({
		...myCharactersQueryOptions({
			systems: game.allowed_char_sheets,
			in_game: false,
		}),
		enabled: rightPanel === "submitCharacter" && !atCharacterLimit,
	});
	// The list also carries characters favorited from the library; only the
	// viewer's own can be submitted.
	const submittableCharacters = (submittableData?.characters ?? []).filter(
		(character) => character.user.id === me?.id,
	);

	const updatePlayerCharacters = (
		userId: number,
		update: (characters: GamePlayerCharacter[]) => GamePlayerCharacter[],
	) =>
		setPlayers((prev) =>
			prev.map((player) =>
				player.id === userId
					? { ...player, characters: update(player.characters) }
					: player,
			),
		);
	// A character leaving or joining a game changes who can submit it.
	const refreshCharacterLists = () => {
		refreshNotifications();
		queryClient.invalidateQueries({ queryKey: ["characters"] });
		queryClient.invalidateQueries({
			queryKey: gameDetailsQueryOptions(gameId).queryKey,
		});
	};

	const [selectedCharacterId, setSelectedCharacterId] = useState<number | null>(null);
	// Bumped after a submit to remount the picker, which clears its input.
	const [characterPickerKey, setCharacterPickerKey] = useState(0);
	const [submitCharacterError, setSubmitCharacterError] = useState<string | null>(null);
	const submitCharacterMutation = useMutation({
		mutationFn: (character: GamePlayerCharacter) =>
			submitCharacter(gameId, character.id),
		onSuccess: (_data, character) => {
			if (me) {
				updatePlayerCharacters(me.id, (characters) =>
					[...characters, character].sort((a, b) =>
						characterDisplayName(a).localeCompare(characterDisplayName(b)),
					),
				);
			}
			setSelectedCharacterId(null);
			setCharacterPickerKey((key) => key + 1);
			refreshCharacterLists();
		},
		onError: (error: unknown) => {
			if (error instanceof ApiError && error.errors[0]?.detail) {
				setSubmitCharacterError(error.errors[0].detail);
			} else {
				setSubmitCharacterError("Failed to submit character");
			}
		},
	});
	const submitSelectedCharacter = (e: React.FormEvent) => {
		e.preventDefault();
		const character = submittableCharacters.find(
			(character) => character.id === selectedCharacterId,
		);
		if (!character) return;
		setSubmitCharacterError(null);
		submitCharacterMutation.mutate({
			id: character.id,
			label: character.label,
			name: character.name,
			type: character.type,
			// The API approves a GM's own submission straight away.
			approved: isGM,
			// The submitter owns it.
			can_view: true,
		});
	};

	const [characterActionError, setCharacterActionError] = useState<string | null>(null);
	const approveCharacterMutation = useMutation({
		mutationFn: (args: { userId: number; characterId: number }) =>
			approveCharacter(gameId, args.characterId),
		onSuccess: (_data, { userId, characterId }) => {
			updatePlayerCharacters(userId, (characters) =>
				characters.map((character) =>
					character.id === characterId ? { ...character, approved: true } : character,
				),
			);
			queryClient.invalidateQueries({
				queryKey: gameDetailsQueryOptions(gameId).queryKey,
			});
			refreshNotifications();
		},
		onError: (error: unknown) =>
			setCharacterActionError(
				error instanceof ApiError && error.errors[0]?.detail
					? error.errors[0].detail
					: "Failed to approve character",
			),
	});
	const removeCharacterMutation = useMutation({
		mutationFn: (args: { userId: number; characterId: number }) =>
			removeCharacter(gameId, args.characterId),
		onSuccess: (_data, { userId, characterId }) => {
			updatePlayerCharacters(userId, (characters) =>
				characters.filter((character) => character.id !== characterId),
			);
			refreshCharacterLists();
		},
		onError: () => setCharacterActionError("Failed to remove character"),
	});

	const submitInvite = (e: React.FormEvent) => {
		e.preventDefault();
		setInviteError(null);
		const username = inviteUsername.trim();
		if (!username) return;
		inviteMutation.mutate(username);
	};
	const [acceptInviteError, setAcceptInviteError] = useState<string | null>(null);
	const acceptInviteMutation = useMutation({
		mutationFn: () => acceptInvite(gameId),
		onSuccess: () => {
			if (!me) return;
			setViewerPlayerState("accepted");
			refreshNotifications();
			setPlayers((prev) => [
				...prev,
				{
					id: me.id,
					username: me.username,
					is_gm: false,
					gm_invited: false,
					gm_transfer_offered: false,
					state: "accepted",
					characters: [],
				},
			]);
		},
		onError: () => setAcceptInviteError("Failed to accept invite"),
	});

	// The primary GM can't be removed or demoted, so their row has no actions.
	const playerActions = (player: GamePlayer): MenuAction[] => {
		if (!me || player.id === game.gm.id) return [];
		const actions: MenuAction[] = [];
		if (isGM || player.id === me.id) {
			actions.push({
				label: player.id === me.id ? "Leave game" : "Remove player",
				onAction: () => deletePlayerMutation.mutate(player.id),
				disabled: deletePlayerMutation.isPending,
			});
		}
		if (isGM && player.state === "accepted") {
			if (player.is_gm) {
				actions.push({
					label: "Remove GM",
					onAction: () => removeGmMutation.mutate(player.id),
					disabled: gmRequestPending,
				});
				if (isPrimaryGM && !pendingTransferPlayer) {
					actions.push({
						label: "Ask to become primary GM",
						onAction: () => setTransferTarget(player),
						disabled: gmRequestPending,
					});
				}
			} else if (player.gm_invited) {
				actions.push({
					label: "Cancel GM request",
					onAction: () => cancelGmInviteMutation.mutate(player.id),
					disabled: gmRequestPending,
				});
			} else {
				actions.push({
					label: "Ask to co-GM",
					onAction: () => inviteGmMutation.mutate(player.id),
					disabled: gmRequestPending,
				});
			}
		}
		return actions;
	};

	return (
		<div>
			<ConfirmDialog
				isOpen={transferTarget !== null}
				onOpenChange={(open) => {
					if (!open) setTransferTarget(null);
				}}
				label="Confirm primary GM transfer"
				message={
					transferTarget
						? `Ask ${transferTarget.username} to become the primary GM? They'll need to accept; until they do, you stay the primary GM. If they accept, you'll stay a co-GM, and they'll be able to remove you. This cannot be undone once they accept unless they offer you primary GM.`
						: ""
				}
				onConfirm={() => {
					if (transferTarget) offerTransferMutation.mutate(transferTarget);
				}}
			/>
			{me && (
				<div className={`hb-topper ${styles["topper"]}`}>
					<div className="trapezoid">
						<button
							type="button"
							className={`${styles.favorite}`}
							onClick={() => favoriteMutation.mutate()}
							disabled={favoriteMutation.isPending}
							title={favorited ? "Unfavorite" : "Favorite"}
						>
							{favorited ? (
								<>
									<img src="/images/icons/bookmark_on.png" alt="" /> Favorited
								</>
							) : (
								<>
									<img src="/images/icons/bookmark_off.png" alt="" /> Favorite
								</>
							)}
						</button>
						{isGM && (
							<Link to="/games/$gameId/edit" params={{ gameId: game.id }}>
								Edit
							</Link>
						)}
					</div>
				</div>
			)}
			<h1 className={`headerbar has-topper ${styles["title"]}`} ref={hbMarginedH1.ref}>
				<i className="ra ra-d6" /> {game.title}
			</h1>

			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMarginedH1.margin}px` } as CSSProperties}
			>
				{me && !isGM && !isPrimaryGM && (
					<div className={styles["report-links"]}>
						<ReportLink targetType="game" targetId={game.id} targetLabel="this game">
							Report game
						</ReportLink>
						{game.advanced_options?.background && (
							<ReportLink
								targetType="game_background"
								targetId={game.id}
								targetLabel="this game's background"
							>
								Report background
							</ReportLink>
						)}
					</div>
				)}
				{viewerPlayer?.gm_invited && !retired && (
					<div className="banner">
						<p>You've been asked to co-GM this game.</p>
						<p className="align-center">
							<Button
								className="skew-btn"
								onPress={() => acceptGmMutation.mutate()}
								isDisabled={gmRequestPending}
							>
								Accept
							</Button>{" "}
							<Button
								className="skew-btn"
								onPress={() => declineGmMutation.mutate()}
								isDisabled={gmRequestPending}
							>
								Decline
							</Button>
						</p>
						{gmError && <div className="error">{gmError}</div>}
					</div>
				)}
				{viewerPlayer?.gm_transfer_offered && !retired && (
					<div className="banner">
						<p>{game.gm.username} asked you to become the primary GM of this game.</p>
						<p className="align-center">
							<Button
								className="skew-btn"
								onPress={() => acceptTransferMutation.mutate()}
								isDisabled={gmRequestPending}
							>
								Accept
							</Button>{" "}
							<Button
								className="skew-btn"
								onPress={() => declineTransferMutation.mutate()}
								isDisabled={gmRequestPending}
							>
								Decline
							</Button>
						</p>
						{gmError && <div className="error">{gmError}</div>}
					</div>
				)}
				{isPrimaryGM && pendingTransferPlayer && !retired && (
					<div className="banner">
						<p>
							You've asked {pendingTransferPlayer.username} to take over as primary GM
							of this game.
						</p>
						<p className="align-center">
							<Button
								className="skew-btn"
								onPress={() => cancelTransferMutation.mutate(pendingTransferPlayer.id)}
								isDisabled={gmRequestPending}
							>
								Cancel request
							</Button>
						</p>
						{gmError && <div className="error">{gmError}</div>}
					</div>
				)}
				{retired && (
					<div className="banner error-banner">
						This game has been retired! That means it's no longer being run.
					</div>
				)}

				<div className={styles["details"]}>
					{game.description && (
						<>
							<TiptapContent
								content={game.description}
								className={styles["full-width"]}
							/>
							<hr />
						</>
					)}

					<DetailRow label="Game Status">
						{status === "open"
							? "Open for game applications"
							: "Closed for applications"}{" "}
						{isGM && (
							<button
								type="button"
								className={styles["inline-action"]}
								onClick={() => toggleStatusMutation.mutate()}
								disabled={toggleStatusMutation.isPending}
							>
								[{" "}
								{status === "open" ? "Close for applications" : "Open to applications"}{" "}
								]
							</button>
						)}
					</DetailRow>
					<DetailRow label="Game Title">{game.title}</DetailRow>
					<DetailRow label="System">{systemName(systems, game.system)}</DetailRow>
					<DetailRow label="Allowed Character Sheets">
						{game.allowed_char_sheets.map((id) => systemName(systems, id)).join(", ")}
					</DetailRow>
					<DetailRow label="Game Master">
						<Link
							to="/user/$userId"
							params={{ userId: game.gm.id }}
							className="username"
						>
							{game.gm.username}
						</Link>
					</DetailRow>
					<DetailRow label="Created">{formatDate(game.created)}</DetailRow>
					<DetailRow label="Post Frequency">
						{game.post_frequency.times_per} post
						{game.post_frequency.times_per > 1 ? "s" : ""} per{" "}
						{game.post_frequency.per_period === "d" ? "day" : "week"}
					</DetailRow>
					<DetailRow label="Number of Players">
						{playerCount} / {game.num_players}
					</DetailRow>
					<DetailRow label="Number of Characters per Player">
						{game.chars_per_player}
					</DetailRow>
					<DetailRow label="Game Forums are">
						{isPublic ? "Public" : "Private"}{" "}
						{isGM && (
							<button
								type="button"
								className={styles["inline-action"]}
								onClick={() => togglePublicMutation.mutate()}
								disabled={togglePublicMutation.isPending}
							>
								[ Make game {!isPublic ? "Public" : "Private"} ]
							</button>
						)}
						{!isGM && isPublic && (
							<>
								{" "}
								<Link to="/forums/{-$forumId}" params={{ forumId: game.root_forum_id }}>
									(Read the forum)
								</Link>
							</>
						)}
					</DetailRow>
					{game.recruitment_thread_id && (
						<DetailRow label="Games Tavern">
							<Link
								to="/forums/thread/$threadId"
								params={{ threadId: game.recruitment_thread_id }}
							>
								Recruitment thread
							</Link>
						</DetailRow>
					)}
					{isPrimaryGM && !retired && (
						<DetailRow label="Retire Game">
							<button
								type="button"
								className={styles["inline-action"]}
								onClick={() => setDisplayRetireConfirm((d) => !d)}
							>
								I want to close and retire this game!
							</button>
						</DetailRow>
					)}
					{isPrimaryGM && !retired && displayRetireConfirm && (
						<div className={`${styles["retire-confirm"]} ${styles["full-width"]}`}>
							Are you sure you want to retire this game?
							<br />
							It will be moved to the Retired Games drawer at the bottom of your{" "}
							<Link to="/games">Games list</Link>. You can come back here and unretire
							it later, if needed.
							<br />
							Any future posts in this game will not show up in the normal notification
							systems and will only be visible by manually checking the game's threads.
							<p>
								<button
									type="button"
									className="skew-btn"
									onClick={() => {
										setRetireError(null);
										toggleRetireMutation.mutate();
									}}
									disabled={toggleRetireMutation.isPending}
								>
									Retire
								</button>{" "}
								<button
									type="button"
									className="skew-btn"
									onClick={() => setDisplayRetireConfirm(false)}
								>
									Cancel
								</button>
							</p>
							{retireError && <div className="error">{retireError}</div>}
						</div>
					)}
					{isPrimaryGM && retired && (
						<DetailRow label="Restore Game">
							<button
								type="button"
								className={styles["inline-action"]}
								onClick={() => {
									setRetireError(null);
									toggleRetireMutation.mutate();
								}}
								disabled={toggleRetireMutation.isPending}
							>
								I want to restore this retired game
							</button>
							{retireError && <div className="error">{retireError}</div>}
						</DetailRow>
					)}
					{game.char_gen_info && (
						<>
							<hr />
							<DetailRow
								label="Character Generation Info"
								className={styles["char-gen-info"]}
							>
								<TiptapContent content={game.char_gen_info} />
							</DetailRow>
						</>
					)}
				</div>

				<div className={styles.columns}>
					<div className={styles["left-col"]}>
						<div id="players">
							<h2 className="headerbar hb-dark" ref={hbMarginedH2.ref}>
								<i className="ra ra-double-team" /> Players in Game
							</h2>
							<ul
								className={styles["row-list"]}
								style={{ marginInline: hbMarginedH2.margin }}
							>
								{playersInGame.map((player) => (
									<li key={player.id}>
										<div className={styles["row"]}>
											<div className={styles["row-label"]}>
												<Link
													to="/user/$userId"
													params={{ userId: player.id }}
													className="username"
												>
													{player.username}
												</Link>
												{player.is_gm && <GMBadge />}
												{player.gm_invited && (
													<span className={styles["pending-badge"]}>Pending GM</span>
												)}
												{player.gm_transfer_offered && (
													<span className={styles["pending-badge"]}>
														Pending primary GM
													</span>
												)}
											</div>
											<ActionsMenu
												label={`Actions for ${player.username}`}
												actions={playerActions(player)}
											/>
										</div>
										{player.characters.length > 0 && (
											<ul className={styles["characters"]}>
												{player.characters.map((character) => {
													const ownsCharacter = player.id === me?.id;
													const ownerLabel = ownerLabelHint(character, ownsCharacter);
													const characterArgs = {
														userId: player.id,
														characterId: character.id,
													};
													return (
														<li key={character.id} className={styles["row"]}>
															<div className={styles["row-label"]}>
																{isGM || ownsCharacter ? (
																	<Link
																		to="/characters/$characterId"
																		params={{ characterId: character.id }}
																	>
																		{characterDisplayName(character)}
																	</Link>
																) : (
																	<span>{characterDisplayName(character)}</span>
																)}
																{ownerLabel && (
																	<span className={styles["owner-label"]}>
																		({ownerLabel})
																	</span>
																)}
																{character.type === "npc" && " (NPC)"}
																{!character.approved && (
																	<span className={styles["pending-badge"]}>
																		Pending
																	</span>
																)}
															</div>
															{/* Approving is the GM's main job here, so it stays in view
																rather than in the menu. */}
															{isGM && !character.approved && (
																<button
																	type="button"
																	className={styles["inline-action"]}
																	onClick={() => {
																		setCharacterActionError(null);
																		approveCharacterMutation.mutate(characterArgs);
																	}}
																	disabled={approveCharacterMutation.isPending}
																>
																	Approve
																</button>
															)}
															<ActionsMenu
																label={`Actions for ${characterDisplayName(character)}`}
																actions={
																	isGM || ownsCharacter
																		? [
																				{
																					label: ownsCharacter
																						? "Withdraw character"
																						: character.approved
																							? "Remove character"
																							: "Reject character",
																					onAction: () => {
																						setCharacterActionError(null);
																						removeCharacterMutation.mutate(
																							characterArgs,
																						);
																					},
																					disabled: removeCharacterMutation.isPending,
																				},
																			]
																		: []
																}
															/>
														</li>
													);
												})}
											</ul>
										)}
									</li>
								))}
							</ul>
							{deletePlayerError && <div className="error">{deletePlayerError}</div>}
							{gmError && <div className="error">{gmError}</div>}
							{characterActionError && (
								<div className="error">{characterActionError}</div>
							)}
							{!retired && isGM && playersAwaitingApproval.length > 0 && (
								<>
									<h2 className="headerbar hb-dark">Players Pending Approval</h2>
									<ul
										className={styles["row-list"]}
										style={{ marginInline: hbMarginedH2.margin }}
									>
										{playersAwaitingApproval.map((player) => (
											<li key={player.id}>
												<div className={styles["row"]}>
													<div className={styles["row-label"]}>
														<Link
															to="/user/$userId"
															params={{ userId: player.id }}
															className="username"
														>
															{player.username}
														</Link>
													</div>
													<div className={styles["action-links"]}>
														<button
															type="button"
															className={styles["inline-action"]}
															onClick={() => approvePlayerMutation.mutate(player.id)}
															disabled={approvePlayerMutation.isPending}
														>
															Approve
														</button>
														<button
															type="button"
															className={styles["inline-action"]}
															onClick={() => deletePlayerMutation.mutate(player.id)}
															disabled={deletePlayerMutation.isPending}
														>
															Reject
														</button>
													</div>
												</div>
											</li>
										))}
									</ul>
									{approvePlayerError && (
										<div className="error">{approvePlayerError}</div>
									)}
								</>
							)}
						</div>

						<div id="invited">
							{!retired && (
								<>
									<h2 className="headerbar hb-dark">
										<i className="ra ra-hourglass" /> Invited
									</h2>
									<div style={{ marginInline: hbMarginedH2.margin }}>
										{playersInvited.length === 0 ? (
											<p className={styles["notice"]}>No pending invites.</p>
										) : (
											<ul className={styles["row-list"]}>
												{playersInvited.map((player) => (
													<li key={player.id}>
														<div className={styles["row"]}>
															<div className={styles["row-label"]}>
																<Link
																	to="/user/$userId"
																	params={{ userId: player.id }}
																	className="username"
																>
																	{player.username}
																</Link>
															</div>
															{isGM && (
																<div className={styles["action-links"]}>
																	<button
																		type="button"
																		className={styles["inline-action"]}
																		onClick={() =>
																			deletePlayerMutation.mutate(player.id)
																		}
																		disabled={deletePlayerMutation.isPending}
																	>
																		Withdraw Invite
																	</button>
																</div>
															)}
														</div>
													</li>
												))}
											</ul>
										)}
										{deletePlayerError && (
											<div className="error">{deletePlayerError}</div>
										)}
										{isGM && (
											<>
												<form className={styles["invite-form"]} onSubmit={submitInvite}>
													<UserAutocomplete
														key={inviteResetKey}
														id="invitee-lookup"
														name="invitee_lookup"
														label="Invite player:"
														onChange={(user) => setInviteUsername(user.username)}
														exclude={(user) =>
															players.some((player) => player.id === user.id)
														}
													/>
													<button
														type="submit"
														className="skew-btn"
														disabled={inviteMutation.isPending}
													>
														Invite
													</button>
												</form>
												{inviteError && <div className="error">{inviteError}</div>}
											</>
										)}
									</div>
								</>
							)}
						</div>

						<div id="decks">
							{!retired && isGM && (
								<div
									className={styles["deck-controls"]}
									style={{ marginLeft: hbMarginedH2.margin }}
								>
									<button
										type="button"
										className="skew-btn"
										popoverTarget="new-deck-popover"
									>
										New Deck
									</button>
								</div>
							)}
							<h2 className="headerbar hb-dark has-topper">
								<i className="ra ra-spades-card" /> Decks
							</h2>
							<div style={{ marginInline: hbMarginedH2.margin }}>
								{decks.length === 0 && (
									<p className={styles["notice"]}>
										There are no decks available at this time
									</p>
								)}
								{decks.length > 0 && (
									<ul className={styles["row-list"]}>
										{decks.map((deck) => {
											const typeName =
												deckTypes.find((deckType) => deckType.short === deck.type)
													?.name ?? deck.type;
											return (
												<li key={deck.id}>
													<div className={styles["deck-info"]}>
														<div>
															<div>{deck.label}</div>
															<div className={styles["deck-type"]}>
																{typeName} &middot; {deck.size - deck.position}/
																{deck.size} cards remaining
															</div>
														</div>
														{isGM && (
															<div className={styles["action-links"]}>
																<button
																	type="button"
																	className={styles["icon-button"]}
																	popoverTarget={`edit-deck-popover-${deck.id}`}
																	title="Edit Deck"
																>
																	<img src="/images/icons/pencil.png" alt="Edit Deck" />
																</button>
																<button
																	type="button"
																	className={styles["icon-button"]}
																	title="Shuffle Deck"
																	onClick={() => {
																		setShuffleDeckError(null);
																		shuffleDeckMutation.mutate(deck.id);
																	}}
																	disabled={shuffleDeckMutation.isPending}
																>
																	<img
																		src="/images/icons/switch.png"
																		alt="Shuffle Deck"
																	/>
																</button>
																<button
																	type="button"
																	className={styles["icon-button"]}
																	title="Delete Deck"
																	onClick={() => {
																		setDeleteDeckError(null);
																		deleteDeckMutation.mutate(deck.id);
																	}}
																	disabled={deleteDeckMutation.isPending}
																>
																	<img
																		src="/images/icons/cross.png"
																		alt="Delete Deck"
																	/>
																</button>
															</div>
														)}
													</div>
												</li>
											);
										})}
									</ul>
								)}
								{shuffleDeckError && <div className="error">{shuffleDeckError}</div>}
								{deleteDeckError && <div className="error">{deleteDeckError}</div>}
							</div>
						</div>
						{approved && (
							<QuickNpcList
								gameId={game.id}
								margin={hbMarginedH2.margin}
								isGM={isGM}
								isReadOnly={!!retired}
							/>
						)}
						{isGM && (
							<DeckFormPopover
								id="new-deck-popover"
								gameId={game.id}
								players={playersInGame}
								deckTypes={deckTypes}
							/>
						)}
						{isGM &&
							decks.map((deck) => (
								<DeckFormPopover
									key={deck.id}
									id={`edit-deck-popover-${deck.id}`}
									gameId={game.id}
									deck={deck}
									players={playersInGame}
									deckTypes={deckTypes}
								/>
							))}
					</div>

					<div className={styles["right-col"]}>
						{rightPanel === "closed" && (
							<div>
								<h2 className="headerbar hb-dark">
									<i className="ra ra-round-shield" /> Game Closed
								</h2>
								<p
									className={styles["notice"]}
									style={{ marginInline: hbMarginedH2.margin }}
								>
									This game is closed for applications
								</p>
							</div>
						)}
						{rightPanel === "loginRequired" && (
							<div>
								<h2 className="headerbar hb-dark">
									<i className="ra ra-player-teleport" /> Join Game
								</h2>
								<div style={{ marginInline: hbMarginedH2.margin }}>
									<p className="align-center">Interested in this game?</p>
									<p className="align-center">
										<Link to="/login" search={{ redirect: `/games/${game.id}` }}>
											Login
										</Link>{" "}
										or <Link to="/register">Register</Link> to join!
									</p>
								</div>
							</div>
						)}
						{rightPanel === "full" && (
							<div>
								<h2 className="headerbar hb-dark">
									<i className="ra ra-round-shield" /> Game Full
								</h2>
								<p
									className={styles["notice"]}
									style={{ marginInline: hbMarginedH2.margin }}
								>
									This game is currently full
								</p>
							</div>
						)}
						{rightPanel === "canApply" && (
							<div>
								<h2 className="headerbar hb-dark">
									<i className="ra ra-player-teleport" /> Join Game
								</h2>
								<div style={{ marginInline: hbMarginedH2.margin }}>
									{game.recruitment_thread_id && (
										<>
											<p>
												<Link
													to="/forums/thread/$threadId"
													params={{ threadId: game.recruitment_thread_id }}
													className="skew-btn"
												>
													<i className="ra ra-beer" /> Apply in Games Tavern
												</Link>
											</p>
											<p>
												<Link
													to="/pms/send"
													search={{ userId: game.gm.id }}
													className="skew-btn"
												>
													<i className="ra ra-quill-ink" /> Message the GM
												</Link>
											</p>
										</>
									)}
									{!game.recruitment_thread_id ? (
										<p className="align-center">
											<button
												type="button"
												className="skew-btn"
												onClick={() => applyMutation.mutate()}
												disabled={applyMutation.isPending}
											>
												Apply to Game
											</button>
										</p>
									) : (
										<p className="align-right">
											<hr />
											<button
												type="button"
												className={styles["inline-action"]}
												onClick={() => applyMutation.mutate()}
												disabled={applyMutation.isPending}
											>
												Apply to game
											</button>
										</p>
									)}
									{applyError && <div className="error">{applyError}</div>}
								</div>
							</div>
						)}
						{rightPanel === "awaitingApproval" && (
							<div>
								<h2 className="headerbar hb-dark">
									<i className="ra ra-player-teleport" /> Join Game
								</h2>
								<div style={{ marginInline: hbMarginedH2.margin }}>
									<p className={styles["notice"]}>
										Your request to join this game is awaiting approval
									</p>
									<p>
										If you're tired of waiting, you can{" "}
										<button
											type="button"
											className={styles["inline-action"]}
											onClick={() => me && deletePlayerMutation.mutate(me.id)}
											disabled={deletePlayerMutation.isPending}
										>
											withdraw
										</button>{" "}
										from the game.
									</p>
								</div>
							</div>
						)}
						{rightPanel === "invited" && (
							<div>
								<h2 className="headerbar hb-dark">
									<i className="ra ra-hourglass" /> Invite Pending
								</h2>
								<div style={{ marginInline: hbMarginedH2.margin }}>
									<p>You've been invited to join this game!</p>
									<p className="align-center">
										<button
											type="button"
											className="skew-btn"
											onClick={() => acceptInviteMutation.mutate()}
											disabled={acceptInviteMutation.isPending}
										>
											Join
										</button>{" "}
										<button
											type="button"
											className="skew-btn"
											onClick={() => me && deletePlayerMutation.mutate(me.id)}
											disabled={deletePlayerMutation.isPending}
										>
											Decline
										</button>
									</p>
									{acceptInviteError && (
										<div className="error">{acceptInviteError}</div>
									)}
								</div>
							</div>
						)}
						{rightPanel === "submitCharacter" && (
							<div id={styles["submit-character"]}>
								<h2 className="headerbar hb-dark">
									<i className="ra ra-player-teleport" /> Submit a Character
								</h2>
								<div style={{ marginInline: hbMarginedH2.margin }}>
									{atCharacterLimit ? (
										<p className={styles["notice"]}>
											You cannot submit any more characters to this game
										</p>
									) : submittableError ? (
										<div className="error">Failed to load your characters</div>
									) : !submittableData ? null : submittableCharacters.length === 0 ? (
										<p className={styles["notice"]}>
											You have no characters available for this game
										</p>
									) : (
										<form
											className={styles["submit-character-form"]}
											onSubmit={submitSelectedCharacter}
										>
											<ComboBox
												key={characterPickerKey}
												id="submit-character-picker"
												name="submit_character"
												items={submittableCharacters}
												getId={(character) => String(character.id)}
												getLabel={(character) =>
													`${character.label} (${character.character_sheet.system.name})`
												}
												placeholder="Choose a character"
												selectedId={
													selectedCharacterId === null
														? null
														: String(selectedCharacterId)
												}
												onChange={(id) =>
													setSelectedCharacterId(id === null ? null : Number(id))
												}
											/>
											<button
												type="submit"
												className="skew-btn"
												disabled={
													selectedCharacterId === null ||
													submitCharacterMutation.isPending
												}
											>
												Submit
											</button>
										</form>
									)}
									{submitCharacterError && (
										<div className="error">{submitCharacterError}</div>
									)}
								</div>
							</div>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}
