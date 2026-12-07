import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { JSONContent } from "@tiptap/core";
import { ApiError, apiFetch } from "#/lib/api";
import type { ScopeValues } from "#/routes/characters/sheets/-components/sheet-values";
import type { SheetSchema } from "#/routes/characters/sheets/-components/types";

export type CharacterType = "pc" | "npc";

export type CharacterAvatar = {
	id: number;
	url: string;
	is_primary: boolean;
};

export type Character = {
	id: number;
	user_id: number;
	label: string;
	name: string | null;
	type: CharacterType;
	values: ScopeValues | null;
	in_library: boolean;
	/** The game the character is submitted to (approved or pending), if any. */
	game_id: number | null;
	character_sheet_id: number;
	/** Still filled once the sheet is deleted; the character renders from `layout`. */
	character_sheet: {
		id: number;
		name: string;
		creator: { id: number; username: string; avatar: string };
		system: { id: string; name: string; has_logo: boolean };
	};
	sheet_deleted: boolean;
	/** The sheet version this character is pinned to. */
	version_id: number;
	version_number: number;
	/** Layout of the sheet version this character is pinned to. */
	layout: SheetSchema;
	avatars: CharacterAvatar[];
	/** Whether the viewer may change the sheet's `live` fields from the display page. */
	can_edit_live: boolean;
};

export type CharacterListItem = {
	id: number;
	label: string;
	name: string | null;
	type: CharacterType;
	in_library: boolean;
	user: { id: number; username: string };
	character_sheet_id: number;
	character_sheet: {
		id: number;
		name: string;
		system: { id: string; name: string; has_logo: boolean };
	};
	sheet_deleted: boolean;
	favorited: boolean;
};

export type GetCharactersResponse = {
	characters: CharacterListItem[];
	total: number;
	page: number;
};

export const myCharactersQueryOptions = (
	params: {
		search?: string;
		type?: CharacterType;
		systems?: string[];
		in_game?: boolean;
		page?: number;
	} = {},
) =>
	queryOptions({
		queryKey: ["characters", "mine", params],
		queryFn: async (): Promise<GetCharactersResponse> => {
			const search = new URLSearchParams();
			if (params.search) search.set("search", params.search);
			if (params.type) search.set("type", params.type);
			for (const systemId of params.systems ?? []) search.append("systems", systemId);
			if (params.in_game !== undefined) search.set("in_game", String(params.in_game));
			if (params.page) search.set("page", String(params.page));
			const qs = search.toString();
			const res = await apiFetch(`/characters${qs ? `?${qs}` : ""}`);
			if (!res.ok) {
				const { errors } = await res.json();
				throw new ApiError(res.status, errors);
			}
			return res.json();
		},
		placeholderData: keepPreviousData,
	});

export type LibraryCharacter = {
	id: number;
	label: string;
	system: { id: string; name: string; has_logo: boolean };
	user: { id: number; username: string };
	favorited: boolean;
};

export type GetLibraryResponse = {
	characters: LibraryCharacter[];
	total: number;
	page: number;
};

export const libraryQueryOptions = (
	params: {
		search?: string;
		type?: CharacterType;
		systems?: string[];
		page?: number;
	} = {},
) =>
	queryOptions({
		queryKey: ["characters", "library", params],
		queryFn: async (): Promise<GetLibraryResponse> => {
			const search = new URLSearchParams();
			if (params.search) search.set("search", params.search);
			if (params.type) search.set("type", params.type);
			for (const systemId of params.systems ?? []) search.append("systems", systemId);
			if (params.page) search.set("page", String(params.page));
			const qs = search.toString();
			const res = await apiFetch(`/characters/library${qs ? `?${qs}` : ""}`);
			if (!res.ok) {
				const { errors } = await res.json();
				throw new ApiError(res.status, errors);
			}
			return res.json();
		},
		placeholderData: keepPreviousData,
	});

export const characterQueryOptions = (characterId: number) =>
	queryOptions({
		queryKey: ["character", characterId],
		queryFn: async (): Promise<Character> => {
			const res = await apiFetch(`/characters/${characterId}`);
			if (!res.ok) {
				const { errors } = await res.json();
				throw new ApiError(res.status, errors);
			}
			return res.json();
		},
	});

export const updateCharacter = async (
	characterId: number,
	data: { label?: string; type?: CharacterType; values?: ScopeValues },
): Promise<Character> => {
	const res = await apiFetch(`/characters/${characterId}`, {
		method: "PATCH",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

// Change one `live: true` field (display mode), leaving the rest of the values
// alone. Open to the owner and the GMs of the game the character is approved in.
export const updateCharacterLiveValue = async (
	characterId: number,
	data: { path: (string | number)[]; value: string | number | boolean },
): Promise<Character> => {
	const res = await apiFetch(`/characters/${characterId}/live_values`, {
		method: "PATCH",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export type CharacterSheetMoves = {
	/** Upgrades: newer published versions of the character's sheet, newest first. */
	versions: { number: number; published_at: string; changelog: JSONContent | null }[];
	/** Changes: published copies of the character's sheet, at any depth. */
	copies: {
		id: number;
		name: string;
		creator: { id: number; username: string };
		latest_version_number: number;
	}[];
};

export const characterSheetMovesQueryOptions = (characterId: number) =>
	queryOptions({
		queryKey: ["character", characterId, "sheetMoves"],
		queryFn: async (): Promise<CharacterSheetMoves> => {
			const res = await apiFetch(`/characters/${characterId}/sheet_moves`);
			if (!res.ok) {
				const { errors } = await res.json();
				throw new ApiError(res.status, errors);
			}
			return res.json();
		},
	});

export type CharacterSheetMovePreview = {
	name: string;
	layout: SheetSchema;
	/** Values the character has that `layout` won't show; they stay saved. */
	hidden_values: { id: string; label: string }[];
};

export const characterSheetMovePreviewQueryOptions = (
	characterId: number,
	sheetId: number,
	version: number,
) =>
	queryOptions({
		queryKey: ["character", characterId, "sheetMoves", "preview", sheetId, version],
		queryFn: async (): Promise<CharacterSheetMovePreview> => {
			const search = new URLSearchParams({
				character_sheet_id: String(sheetId),
				version: String(version),
			});
			const res = await apiFetch(
				`/characters/${characterId}/sheet_moves/preview?${search}`,
			);
			if (!res.ok) {
				const { errors } = await res.json();
				throw new ApiError(res.status, errors);
			}
			return res.json();
		},
	});

// Upgrades (a newer version of the same sheet) or changes (a version of a copy
// of it). Every character moves, or none do.
export const moveCharacterSheet = async (data: {
	character_ids: number[];
	character_sheet_id: number;
	version: number;
}): Promise<void> => {
	const res = await apiFetch("/characters/sheet_moves", {
		method: "POST",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const toggleCharacterLibrary = async (characterId: number): Promise<void> => {
	const res = await apiFetch(`/characters/${characterId}/toggle_library`, {
		method: "PATCH",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export const toggleCharacterFavorite = async (
	characterId: number,
): Promise<{ favorited: boolean }> => {
	const res = await apiFetch(`/characters/${characterId}/toggle_favorite`, {
		method: "PATCH",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const deleteCharacter = async (characterId: number): Promise<void> => {
	const res = await apiFetch(`/characters/${characterId}`, { method: "DELETE" });
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export type NewCharacterInput = {
	label: string;
	character_sheet_id: number;
	type: CharacterType;
};

export const createCharacter = async (
	data: NewCharacterInput,
): Promise<{ id: number }> => {
	const res = await apiFetch("/characters/", {
		method: "POST",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const addCharacterAvatar = async (
	characterId: number,
	avatar: File,
): Promise<{ success: boolean; avatar: CharacterAvatar }> => {
	const formData = new FormData();
	formData.append("avatar", avatar);

	const res = await apiFetch(`/characters/${characterId}/avatar`, {
		method: "POST",
		body: formData,
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const deleteCharacterAvatar = async (
	characterId: number,
	avatarId: number,
): Promise<{ success: boolean }> => {
	const res = await apiFetch(`/characters/${characterId}/avatar/${avatarId}`, {
		method: "DELETE",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const setPrimaryCharacterAvatar = async (
	characterId: number,
	avatarId: number,
): Promise<{ success: boolean; avatar: CharacterAvatar }> => {
	const res = await apiFetch(`/characters/${characterId}/avatar/${avatarId}`, {
		method: "PATCH",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};
