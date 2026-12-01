import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { ApiError, apiFetch } from "#/lib/api";

export type SearchUser = {
	id: number;
	username: string;
};

type ActiveGame = {
	id: number;
	name: string;
	isGM: boolean;
	system: string;
	forumId: number | null;
};

type System = {
	id: string;
	name: string;
	has_logo: boolean;
};

type SystemCount = {
	system: System;
	count: number;
};

type SystemsCount = {
	count: number;
	systems: SystemCount[];
};

export type UserProfile = {
	id: number;
	username: string;
	avatar: string;
	joinDate: string;
	lastActivity: string | null;
	banned: string | null;
	pronouns: string | null;
	showAge: boolean;
	age: string | null;
	location: string | null;
	lookingForAGame: boolean;
	gameInterests: string | null;
	postCount: number;
	communityPostCount: number;
	gamePostCount: number;
	activeGames: ActiveGame[];
	characters: SystemsCount;
	gmStats: SystemsCount;
};

export function userQueryOptions(userId: number) {
	return queryOptions({
		queryKey: ["users", userId],
		queryFn: async (): Promise<UserProfile> => {
			const res = await apiFetch(`/users/${userId}`);
			if (!res.ok) throw new Error("Failed to fetch user");
			const { user } = await res.json();
			return user;
		},
	});
}

export type UserListRow = {
	id: number;
	username: string;
	avatar: string;
	joinDate: string;
	lastActivity?: string | null;
	activated: boolean;
	banned?: string | null;
	// "full" fields, only present when the list is requested with full=true
	pronouns?: string | null;
	showAge?: boolean;
	age?: string | null;
	location?: string | null;
};

export type UsersListResponse = {
	users: UserListRow[];
	count: number;
	page: number;
};

export function usersListQueryOptions(params: {
	page: number;
	prefix?: string;
	banned?: boolean;
	full?: boolean;
}) {
	return queryOptions({
		queryKey: ["users", "list", params],
		queryFn: async (): Promise<UsersListResponse> => {
			const search = new URLSearchParams({ page: String(params.page) });
			if (params.prefix) search.set("prefix", params.prefix);
			if (params.banned !== undefined) search.set("banned", String(params.banned));
			if (params.full) search.set("full", "true");
			const res = await apiFetch(`/users?${search}`);
			if (!res.ok) throw new Error("Failed to fetch users");
			return res.json();
		},
		staleTime: 1000 * 30,
	});
}

// TODO: this endpoint doesn't exist yet — mock the request/latency for now so the
// ACP button exercises a real pending/settled cycle. Swap the body for an
// `apiFetch(...)` call once the API lands.
const mockApiCall = (label: string, userId: number) =>
	new Promise<void>((resolve) => {
		console.info(`[mock] ${label} for user ${userId}`);
		setTimeout(resolve, 600);
	});

export const sendActivationLink = (userId: number): Promise<void> =>
	mockApiCall("send activation link", userId);

// Toggles the ban: bans an unbanned user, unbans a banned one. The reason, if
// any, goes in the user's moderation log.
export const toggleUserBan = async (userId: number, reason?: string): Promise<void> => {
	const res = await apiFetch(`/users/${userId}/ban`, {
		method: "PATCH",
		body: reason ? JSON.stringify({ reason }) : undefined,
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export type ModActionType = "note" | "warning" | "ban" | "unban";

export type ModAction = {
	id: number;
	type: ModActionType;
	body: string | null;
	createdAt: string;
	actor: SearchUser;
};

export type UserModeration = {
	user: {
		id: number;
		username: string;
		banned: string | null;
		bannedBy: SearchUser | null;
		activated: boolean;
	};
	actions: ModAction[];
};

export const MOD_TEXT_MAX = 5000;

export const userModerationQueryOptions = (userId: number) =>
	queryOptions({
		queryKey: ["users", "moderation", userId],
		queryFn: async (): Promise<UserModeration> => {
			const res = await apiFetch(`/users/${userId}/moderation`);
			if (!res.ok) {
				const { errors } = await res.json().catch(() => ({ errors: [] }));
				throw new ApiError(res.status, errors);
			}
			return res.json();
		},
	});

export const addModAction = async ({
	userId,
	type,
	body,
}: {
	userId: number;
	type: "note" | "warning";
	body: string;
}): Promise<ModAction> => {
	const res = await apiFetch(`/users/${userId}/mod-actions`, {
		method: "POST",
		body: JSON.stringify({ type, body }),
	});
	if (!res.ok) {
		const { errors } = await res.json().catch(() => ({ errors: [] }));
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const invalidateUserModeration = (queryClient: QueryClient, userId: number) =>
	Promise.all([
		queryClient.invalidateQueries({ queryKey: ["users", "moderation", userId] }),
		queryClient.invalidateQueries({ queryKey: ["users", "list"] }),
	]);

export const modActionErrorMessage = (error: unknown): string => {
	if (error instanceof ApiError) {
		if (error.status === 403) return "You don't have permission to do that.";
		if (error.status === 404) return "That user no longer exists.";
		const details = error.errors.map((e) => e.detail).filter(Boolean);
		if (error.status === 422 && details.length > 0) return details.join(" ");
	}
	return "Something went wrong. Please try again.";
};

export const moderatorsQueryOptions = queryOptions({
	queryKey: ["users", "moderators"],
	queryFn: async (): Promise<SearchUser[]> => {
		const res = await apiFetch("/users/moderators");
		if (!res.ok) throw new Error("Failed to fetch moderators");
		return ((await res.json()) as { moderators: SearchUser[] }).moderators;
	},
	staleTime: 1000 * 60 * 5,
});

export const searchUsers = async (username: string): Promise<SearchUser[]> => {
	const res = await apiFetch(
		`/users/autocomplete?username=${encodeURIComponent(username)}`,
	);
	if (!res.ok) {
		throw new Error("Failed to search users");
	}
	return ((await res.json()) as { users: SearchUser[] }).users;
};

// Users whose name starts with `prefix`, for the editor's @mention picker.
export const usersAutocompleteQueryOptions = (prefix: string, limit = 8) =>
	queryOptions({
		queryKey: ["users", "autocomplete", prefix, limit],
		queryFn: async (): Promise<SearchUser[]> => {
			const res = await apiFetch(
				`/users/autocomplete?username=${encodeURIComponent(prefix)}&limit=${limit}`,
			);
			if (!res.ok) throw new Error("Failed to search users");
			return ((await res.json()) as { users: SearchUser[] }).users;
		},
		staleTime: 1000 * 30,
	});

export const searchUserByUsername = async (
	username: string,
): Promise<SearchUser | null> => {
	const res = await apiFetch(`/users/search?username=${encodeURIComponent(username)}`);
	if (res.status === 404) {
		return null;
	}
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	const { user } = await res.json();
	return user;
};

export const searchUserById = async (id: number): Promise<SearchUser | null> => {
	const res = await apiFetch(`/users/search?id=${id}`);
	if (res.status === 404) {
		return null;
	}
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	const { user } = await res.json();
	return user;
};

export function searchUserByIdQueryOptions(id: number) {
	return queryOptions({
		queryKey: ["users", "search", { id }],
		queryFn: () => searchUserById(id),
	});
}
