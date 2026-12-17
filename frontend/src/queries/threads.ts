import { queryOptions } from "@tanstack/react-query";
import type { JSONContent } from "@tiptap/core";
import { ApiError, apiFetch } from "#/lib/api";
import type { ForumPermission } from "#/queries/forums";
import type {
	Post as FullPost,
	PostAttachmentsInput,
	PostedNpcInput,
} from "#/queries/posts";

export type ThreadOptions = {
	sticky: boolean;
	locked: boolean;
	allow_public_posting: boolean;
	allow_rolls: boolean;
	allow_draws: boolean;
};

// A poll as submitted (create and edit). Options are in display order; an edit
// keeps an existing option (and its votes) by sending its id.
export type PollOptionInput = {
	id?: number;
	text: string;
};

export type PollInput = {
	question: string;
	options_per_user: number;
	allow_revoting: boolean;
	options: PollOptionInput[];
};

export type PollOptionData = {
	id: number;
	text: string;
	// Null while the viewer can't see results.
	votes: number | null;
};

export type PollData = {
	question: string;
	options_per_user: number;
	allow_revoting: boolean;
	options: PollOptionData[];
	// The option ids the viewer voted for.
	my_votes: number[];
	voted: boolean;
	can_vote: boolean;
	show_results: boolean;
	// Null while results are hidden.
	total_voters: number | null;
};

type Author = {
	id: number;
	username: string;
};

type Post = {
	id: number;
	title: string;
	datestamp: string;
	author: Author;
};

export type Thread = {
	id: number;
	first_post: Post;
	last_post: Post;
	options: ThreadOptions;
	post_count: number;
	has_unread: boolean;
};

type ThreadsResponse = {
	threads: Thread[];
	count: number;
	page: number;
};

export type ThreadForum = {
	id: number;
	title: string;
	game_id: number | null;
	// The parent forums, outermost first, without the site root.
	heritage: { id: number; title: string }[];
};

export type ThreadWithForum = Thread & { forum: ThreadForum };

export const RECENT_SCOPES = [
	"latest",
	"latest_game",
	"latest_public",
	"unread",
] as const;
export type RecentScope = (typeof RECENT_SCOPES)[number];

export const RECENT_SCOPE_LABELS: Record<RecentScope, string> = {
	latest: "Latest Posts",
	latest_game: "Latest Game Posts",
	latest_public: "Latest Public Game Posts",
	unread: "Unread Posts",
};

type RecentThreadsResponse = {
	threads: ThreadWithForum[];
	count: number;
	page: number;
};

// Threads with a post in the last week. "unread" needs a login. `limit` overrides
// the page size (the homepage widgets show a handful).
export function recentThreadsQueryOptions(
	scope: RecentScope,
	page = 1,
	limit?: number,
) {
	return queryOptions({
		queryKey: ["threads", "recent", scope, page, limit],
		queryFn: async (): Promise<RecentThreadsResponse> => {
			const limitParam = limit === undefined ? "" : `&limit=${limit}`;
			const res = await apiFetch(
				`/threads/search?scope=${scope}&page=${page}${limitParam}`,
			);
			if (!res.ok) throw new Error("Failed to fetch recent threads");
			return res.json();
		},
	});
}

export type Announcement = {
	id: number;
	title: string;
	post: FullPost;
};

export function announcementQueryOptions() {
	return queryOptions({
		queryKey: ["threads", "announcement"],
		queryFn: async (): Promise<Announcement> => {
			const res = await apiFetch("/threads/announcement");
			if (!res.ok) throw new Error("Failed to fetch announcement");
			return res.json();
		},
	});
}

export type ThreadDetails = {
	id: number;
	forum_id: number;
	title: string;
	summary: string;
	options: ThreadOptions;
	first_post_id: number;
	// The user's permissions on the thread's forum.
	permissions: ForumPermission[];
	// The user reads every note in the thread (a moderator or the game's GM).
	sees_all_notes: boolean;
	// Null for guests, or when the thread is fully read.
	first_unread_post_id: number | null;
	first_unread_page: number | null;
	last_post_id: number;
	last_page: number;
	poll: PollData | null;
	// The user is subscribed to this thread itself (not just its forum).
	subscribed: boolean;
};

export function threadsQueryOptions(forumId: number, page = 1) {
	return queryOptions({
		queryKey: ["threads", forumId, page],
		queryFn: async (): Promise<ThreadsResponse> => {
			const res = await apiFetch(`/threads?forum_id=${forumId}&page=${page}`);
			if (!res.ok) throw new Error("Failed to fetch threads");
			return res.json();
		},
	});
}

export function threadQueryOptions(threadId: number) {
	return queryOptions({
		queryKey: ["threads", threadId, "details"],
		queryFn: async (): Promise<ThreadDetails> => {
			const res = await apiFetch(`/threads/${threadId}`);
			if (!res.ok) throw new Error("Failed to fetch thread");
			return res.json();
		},
	});
}

const threadAction = async (path: string, body?: unknown): Promise<void> => {
	const res = await apiFetch(path, {
		method: "POST",
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

// postId is the last post shown on the page the user is viewing; postIds are all
// the posts on it, whose mention notifications the server dismisses.
export const recordThreadRead = (threadId: number, postId: number, postIds: number[]) =>
	threadAction(`/threads/${threadId}/read`, {
		post_id: postId,
		post_ids: postIds,
	});

// Makes the newest post unread again.
export const markThreadUnread = (threadId: number) =>
	threadAction(`/threads/${threadId}/mark-unread`);

// Only the fields present change. The webhook is write-only; "" or null clears it.
export type ThreadOptionsUpdate = Partial<ThreadOptions> & {
	discord_webhook?: string | null;
};

export const updateThread = async (
	threadId: number,
	options: ThreadOptionsUpdate,
): Promise<ThreadOptions> => {
	const res = await apiFetch(`/threads/${threadId}`, {
		method: "PATCH",
		body: JSON.stringify({ options }),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

// Casts or replaces the viewer's vote; returns the poll as the viewer now sees it.
export const voteInPoll = async (
	threadId: number,
	optionIds: number[],
): Promise<PollData> => {
	const res = await apiFetch(`/threads/${threadId}/poll/vote`, {
		method: "PUT",
		body: JSON.stringify({ option_ids: optionIds }),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const createThread = async (
	data: {
		forum_id: number;
		title: string;
		body: JSONContent;
		// The webhook is write-only here; thread reads never return it.
		options?: Partial<ThreadOptions> & { discord_webhook?: string | null };
		poll?: PollInput;
		// Null (or absent) posts as the user.
		posted_as_id?: number | null;
		// Null (or absent) is the character's primary avatar.
		posted_avatar_id?: number | null;
		// A quick NPC instead of a character; sending both is a 400.
		posted_npc?: PostedNpcInput | null;
	} & PostAttachmentsInput,
): Promise<{ id: number }> => {
	const res = await apiFetch("/threads", {
		method: "POST",
		body: JSON.stringify({ options: {}, ...data }),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};
