import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { JSONContent } from "@tiptap/core";
import type { DiceRule } from "#/components/dice/dice-rules";
import { ApiError, apiFetch } from "#/lib/api";
import type { CharacterType } from "#/queries/character";

export type GamePlayerState = "invited" | "applied" | "accepted";

export type GamePlayerCharacter = {
	id: number;
	/** The owner's private handle. */
	label: string;
	/** The in-game name others see; null for characters without one. */
	name: string | null;
	type: CharacterType;
	approved: boolean;
	/** Whether the viewer may open the character's page. */
	can_view: boolean;
};

export type GamePlayer = {
	id: number;
	username: string;
	is_gm: boolean;
	// A pending co-GM request the player hasn't answered yet.
	gm_invited: boolean;
	// A pending offer to take over as primary GM the co-GM hasn't answered yet.
	gm_transfer_offered: boolean;
	state: GamePlayerState;
	// Pending characters are only included for the game's GMs and their owner.
	characters: GamePlayerCharacter[];
};

export type BackgroundPosition =
	| "center"
	| "top"
	| "bottom"
	| "left"
	| "right"
	| "top left"
	| "top right"
	| "bottom left"
	| "bottom right";
export type BackgroundSize = "width" | "cover" | "contain";

export type GameBackgroundSettings = {
	position: BackgroundPosition;
	size: BackgroundSize;
	fixed: boolean;
	color: string | null;
};

export type GameBackground = GameBackgroundSettings & { url: string };

export type { DiceRule };

export type GameAdvancedOptions = {
	background: GameBackground | null;
	dice_rules: DiceRule[];
};

export type GameAdvancedOptionsInput = {
	background: GameBackgroundSettings | null;
	/** Omitted keeps the game's stored rules; `[]` clears them. */
	dice_rules?: DiceRule[];
};

export type GameDetails = {
	id: number;
	// False for a private game the viewer is outside of: only its basic facts.
	can_view: boolean;
	title: string;
	system: string;
	allowed_char_sheets: string[];
	gm: { id: number; username: string };
	created: string;
	end: string | null;
	post_frequency: { times_per: number; per_period: "d" | "w" };
	num_players: number;
	chars_per_player: number;
	description: JSONContent | null;
	summary: string;
	char_gen_info: JSONContent | null;
	root_forum_id: number;
	status: "open" | "closed";
	public: boolean;
	recruitment_thread_id: number | null;
	advanced_options: GameAdvancedOptions | null;
	retired: string | null;
	players: GamePlayer[];
	viewer_state: GamePlayerState | null;
	favorited: boolean;
};

export type Deck = {
	id: number;
	label: string;
	type: string;
	size: number;
	position: number;
	permissions: number[];
};

export type GameListItem = {
	id: number;
	title: string;
	system: string;
	gm: { id: number; username: string };
	post_frequency: { times_per: number; per_period: "d" | "w" };
	num_players: number;
	player_count: number;
	forum_id: number;
	is_retired: boolean;
	status: "open" | "closed";
	public: boolean;
	favorited: boolean;
};

export type MyGameListItem = GameListItem & {
	is_gm: boolean;
	system_sort_name: string;
	// Datetime of the game's newest post; null if it has none.
	last_activity: string | null;
	// Whether the game's forum (or a readable subforum) has unread posts.
	has_unread: boolean;
};

export const myGamesQueryOptions = () =>
	queryOptions({
		queryKey: ["games", "mine"],
		queryFn: async (): Promise<MyGameListItem[]> => {
			const res = await apiFetch("/games/my");
			if (!res.ok) throw new Error("Failed to fetch games");
			return (await res.json()).games;
		},
		staleTime: 1000 * 60,
	});

export type BrowseGamesResponse = {
	games: GameListItem[];
	count: number;
	page: number;
};

export const browseGamesQueryOptions = (
	params: {
		search?: string;
		systems?: string[];
		status?: "open" | "closed";
		freq_op?: "gte" | "lte" | "eq";
		freq?: string;
		page?: number;
	} = {},
) =>
	queryOptions({
		queryKey: ["games", "browse", params],
		queryFn: async (): Promise<BrowseGamesResponse> => {
			const search = new URLSearchParams();
			if (params.search) search.set("search", params.search);
			if (params.status) search.set("status", params.status);
			if (params.freq_op && params.freq) {
				search.set("freq_op", params.freq_op);
				search.set("freq", params.freq);
			}
			for (const systemId of params.systems ?? []) search.append("systems", systemId);
			if (params.page) search.set("page", String(params.page));
			const qs = search.toString();
			const res = await apiFetch(`/games/${qs ? `?${qs}` : ""}`);
			if (!res.ok) throw new Error("Failed to fetch games");
			return res.json();
		},
		placeholderData: keepPreviousData,
	});

// With no systemId, returns the latest games across all systems. `excludeMine`
// leaves out games the viewer is already in (the homepage).
export const latestGamesQueryOptions = (
	systemId: string | null,
	{ excludeMine = false }: { excludeMine?: boolean } = {},
) =>
	queryOptions({
		queryKey: ["games", "latest", systemId, excludeMine],
		queryFn: async (): Promise<GameListItem[]> => {
			const params = new URLSearchParams();
			if (systemId) params.set("system", systemId);
			if (excludeMine) params.set("exclude_mine", "true");
			const qs = params.size ? `?${params}` : "";
			const res = await apiFetch(`/games/latest${qs}`);
			if (!res.ok) throw new Error("Failed to fetch latest games");
			return (await res.json()).games;
		},
		staleTime: 1000 * 60,
	});

export const gameDetailsQueryOptions = (gameId: number) =>
	queryOptions({
		queryKey: ["game", gameId],
		queryFn: async (): Promise<GameDetails> => {
			const res = await apiFetch(`/games/${gameId}`);
			if (!res.ok) throw new Error("Failed to fetch game data");
			return res.json();
		},
		staleTime: 1000 * 60 * 5,
	});

export type NewGameInput = {
	title: string;
	system_id: string;
	allowed_char_sheets: string[];
	post_frequency: string;
	num_players: number;
	chars_per_player: number;
	description: JSONContent | null;
	char_gen_info: JSONContent | null;
	public: boolean;
	recruitment_thread_id: number | null;
	advanced_options: GameAdvancedOptionsInput | null;
};

export const favoriteGame = async (gameId: number): Promise<{ favorite: boolean }> => {
	const res = await apiFetch(`/games/${gameId}/favorite`, { method: "POST" });
	if (!res.ok) throw new Error("Failed to favorite game");
	return res.json();
};

export const invitePlayer = async (gameId: number, username: string): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/invite`, {
		method: "POST",
		body: JSON.stringify({ username }),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const toggleGameFlag = async (
	gameId: number,
	key: "status" | "public",
): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/toggle/${key}`, { method: "PATCH" });
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const toggleRetireGame = async (gameId: number): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/retire`, { method: "PATCH" });
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const applyToGame = async (gameId: number): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/apply`, { method: "POST" });
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const submitCharacter = async (
	gameId: number,
	characterId: number,
): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/characters`, {
		method: "POST",
		body: JSON.stringify({ character_id: characterId }),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const approveCharacter = async (
	gameId: number,
	characterId: number,
): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/characters/${characterId}/approve`, {
		method: "POST",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

// Rejects, removes, or withdraws a character, depending on who asks.
export const removeCharacter = async (
	gameId: number,
	characterId: number,
): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/characters/${characterId}`, {
		method: "DELETE",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const acceptInvite = async (gameId: number): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/accept_invite`, { method: "POST" });
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const approvePlayer = async (gameId: number, userId: number): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/player/${userId}/approve`, {
		method: "POST",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

const gmRequest = async (path: string, method: "POST" | "DELETE"): Promise<void> => {
	const res = await apiFetch(path, { method });
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const inviteGm = (gameId: number, userId: number): Promise<void> =>
	gmRequest(`/games/${gameId}/player/${userId}/invite_gm`, "POST");

export const cancelGmInvite = (gameId: number, userId: number): Promise<void> =>
	gmRequest(`/games/${gameId}/player/${userId}/invite_gm`, "DELETE");

export const removeGm = (gameId: number, userId: number): Promise<void> =>
	gmRequest(`/games/${gameId}/player/${userId}/remove_gm`, "POST");

export const offerTransferGm = (gameId: number, userId: number): Promise<void> =>
	gmRequest(`/games/${gameId}/player/${userId}/transfer_gm`, "POST");

export const cancelTransferGm = (gameId: number, userId: number): Promise<void> =>
	gmRequest(`/games/${gameId}/player/${userId}/transfer_gm`, "DELETE");

export const acceptTransfer = (gameId: number): Promise<void> =>
	gmRequest(`/games/${gameId}/accept_transfer`, "POST");

export const declineTransfer = (gameId: number): Promise<void> =>
	gmRequest(`/games/${gameId}/decline_transfer`, "POST");

export const acceptGm = (gameId: number): Promise<void> =>
	gmRequest(`/games/${gameId}/accept_gm`, "POST");

export const declineGm = (gameId: number): Promise<void> =>
	gmRequest(`/games/${gameId}/decline_gm`, "POST");

export const deletePlayer = async (gameId: number, userId: number): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/player/${userId}`, {
		method: "DELETE",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const createGame = async (data: NewGameInput): Promise<{ id: number }> => {
	const res = await apiFetch("/games/", {
		method: "POST",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export type UpdateGameInput = NewGameInput;

export const updateGame = async (
	gameId: number,
	data: UpdateGameInput,
): Promise<{ id: number }> => {
	const res = await apiFetch(`/games/${gameId}`, {
		method: "PATCH",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const uploadGameBackground = async (
	gameId: number,
	image: File,
): Promise<GameBackground> => {
	const formData = new FormData();
	formData.append("image", image);

	const res = await apiFetch(`/games/${gameId}/background`, {
		method: "POST",
		body: formData,
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const deleteGameBackground = async (gameId: number): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/background`, { method: "DELETE" });
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const decksQueryOptions = (gameId: number) =>
	queryOptions({
		queryKey: ["decks", gameId],
		queryFn: async (): Promise<Deck[]> => {
			const res = await apiFetch(`/games/${gameId}/decks`);
			if (!res.ok) throw new Error("Failed to fetch decks");
			return (await res.json()).decks;
		},
	});

export type DeckInput = {
	label: string;
	type: string;
	permissions: number[];
};

export const createDeck = async (
	gameId: number,
	data: DeckInput,
): Promise<{ id: number }> => {
	const res = await apiFetch(`/games/${gameId}/decks`, {
		method: "POST",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const updateDeck = async (
	gameId: number,
	deckId: number,
	data: DeckInput,
): Promise<{ id: number }> => {
	const res = await apiFetch(`/games/${gameId}/decks/${deckId}`, {
		method: "PATCH",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const shuffleDeck = async (gameId: number, deckId: number): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/decks/${deckId}/shuffle`, {
		method: "PATCH",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const deleteDeck = async (gameId: number, deckId: number): Promise<void> => {
	const res = await apiFetch(`/games/${gameId}/decks/${deckId}`, {
		method: "DELETE",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};
