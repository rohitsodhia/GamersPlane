import { queryOptions } from "@tanstack/react-query";
import type { JSONContent } from "@tiptap/core";
import type { ContentMention } from "#/components/tiptap/tiptap-node/mention-node/mention";
import { ApiError, apiFetch } from "#/lib/api";
import type {
	DiceSystem,
	FengShuiRollType,
	PbtaRollOptions,
	PbtaRollSummary,
	RollDiceResult,
	TorRollOptions,
	TorRollSummary,
} from "#/queries/dice";
import type { ContentNpc } from "#/queries/quick-npcs";
import type { PollData, PollInput, ThreadOptionsUpdate } from "#/queries/threads";

type Author = {
	id: number;
	username: string;
	avatar: string;
	last_activity: string | null;
};

// What a viewer without the dice may see of a roll's outcome.
export type PostRollSummary =
	| { total: number }
	| PbtaRollSummary
	| TorRollSummary
	| { groups: { total: number; successes: boolean; target?: number | null }[] }
	| {
			net_success: number;
			net_advantage: number;
			triumph: number;
			despair: number;
	  };

// A roll as the viewer may see it: null means withheld from them. The author and
// moderators get everything, with the flags saying what others can't see.
export type PostRoll = {
	id: number;
	type: DiceSystem;
	reason: string | null;
	input: string | null;
	options: Record<string, unknown> | null;
	result: RollDiceResult | null;
	summary: PostRollSummary | null;
	hide_reason: boolean;
	hide_dice: boolean;
	hide_result: boolean;
};

// Unrevealed cards are null unless the viewer is the post's author.
export type PostDraw = {
	id: number;
	deck_id: number | null;
	deck_label: string;
	deck_type: string;
	reason: string;
	cards: (number | null)[];
	revealed: boolean[];
};

// The character a post was written as. `can_view` is whether the viewer may open
// its sheet.
export type PostedAs = {
	id: number;
	name: string;
	// The avatar shown: the chosen one, else the primary.
	avatar_id: number | null;
	avatar: string | null;
	can_view: boolean;
};

// The quick NPC a post was written as (a name and optional image; no sheet). Still
// sent after the NPC has been deleted.
export type PostedNpc = {
	id: number;
	name: string;
	image: string | null;
};

// A quick NPC to post as; the matching name and image pair is found or made.
export type PostedNpcInput = {
	name: string;
	image_id: number | null;
};

export type Post = {
	id: number;
	title: string;
	datestamp: string;
	author: Author;
	posted_as: PostedAs | null;
	// Set instead of posted_as.
	posted_npc: PostedNpc | null;
	body: JSONContent;
	// The quick NPCs the body's speaker blocks name.
	content_npcs: ContentNpc[];
	// The users the body's @mentions name (quoted ones too); unknown users are left out.
	content_mentions: ContentMention[];
	// The users the body's notes are addressed to (a note's stub too); unknown users
	// are left out. The body itself is already stripped of notes this viewer can't read.
	note_recipients: ContentMention[];
	rolls: PostRoll[];
	draws: PostDraw[];
};

export type PostDetails = Post & {
	is_first_post: boolean;
	// Only set for the author of the thread's first post.
	discord_webhook: string | null;
	thread_id: number;
	forum_id: number;
	page: number;
	// Only on a first post, and only for someone who can edit it.
	poll: PollData | null;
};

export type PostsResponse = {
	posts: Post[];
	count: number;
	page: number;
};

export function postsQueryOptions(threadId: number, page = 1) {
	return queryOptions({
		queryKey: ["posts", threadId, page],
		queryFn: async (): Promise<PostsResponse> => {
			const res = await apiFetch(`/posts?thread_id=${threadId}&page=${page}`);
			if (!res.ok) throw new Error("Failed to fetch posts");
			return res.json();
		},
	});
}

// The page of the thread that `postId` is on (page 1 if it isn't in the thread),
// for old site links that named a post rather than a page.
export async function fetchPostsPageOf(
	threadId: number,
	postId: number,
): Promise<PostsResponse> {
	const res = await apiFetch(`/posts?thread_id=${threadId}&post_id=${postId}`);
	if (!res.ok) throw new Error("Failed to fetch posts");
	return res.json();
}

export function postQueryOptions(postId: number) {
	return queryOptions({
		queryKey: ["posts", postId, "details"],
		queryFn: async (): Promise<PostDetails> => {
			const res = await apiFetch(`/posts/${postId}`);
			if (!res.ok) throw new Error("Failed to fetch post");
			return res.json();
		},
	});
}

export const MAX_ROLLS_PER_POST = 10;
export const MAX_DRAWS_PER_POST = 10;

export type NewRollInput = {
	type: DiceSystem;
	roll: string;
	reason?: string;
	// Only the options the system reads are sent.
	options: {
		modifier?: number;
		roll_type?: FengShuiRollType;
	} & Partial<PbtaRollOptions> &
		Partial<TorRollOptions>;
	hide_reason: boolean;
	hide_dice: boolean;
	hide_result: boolean;
};

export type NewDrawInput = {
	deck_id: number;
	count: number;
	reason: string;
};

// Rolls happen, and cards are taken, when the post is saved.
export type PostAttachmentsInput = {
	rolls?: NewRollInput[];
	draws?: NewDrawInput[];
};

export const createPost = async (
	data: {
		thread_id: number;
		title: string;
		body: JSONContent;
		// Null (or absent) posts as the user.
		posted_as_id?: number | null;
		// Null (or absent) is the character's primary avatar.
		posted_avatar_id?: number | null;
		// A quick NPC instead of a character; sending both is a 400.
		posted_npc?: PostedNpcInput | null;
	} & PostAttachmentsInput,
): Promise<{ id: number }> => {
	const res = await apiFetch("/posts", {
		method: "POST",
		body: JSON.stringify(data),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

export const deletePost = async (postId: number): Promise<void> => {
	const res = await apiFetch(`/posts/${postId}`, { method: "DELETE" });
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
};

export type RollVisibilityInput = {
	id: number;
	hide_reason: boolean;
	hide_dice: boolean;
	hide_result: boolean;
};

// Existing rolls and draws are never changed by an edit apart from their roll
// visibility; the new ones are added.
export const editPost = async (
	data: {
		post_id: number;
		title: string;
		body: JSONContent;
		roll_visibility?: RollVisibilityInput[];
		// A minor edit doesn't ping the thread's Discord webhook.
		minor_edit?: boolean;
		// Absent leaves it alone; null posts as the user. Author only.
		posted_as_id?: number | null;
		// Absent keeps the avatar (or resets it when the character changes); null is
		// the character's primary.
		posted_avatar_id?: number | null;
		// Absent leaves the quick NPC alone; null clears it. Author only.
		posted_npc?: PostedNpcInput | null;
		// Only for a thread's first post.
		thread_options?: ThreadOptionsUpdate;
		// Absent leaves the poll alone; null removes it (and its votes).
		poll?: PollInput | null;
	} & PostAttachmentsInput,
): Promise<{ id: number }> => {
	const { post_id, ...body } = data;
	const res = await apiFetch(`/posts/${post_id}`, {
		method: "PATCH",
		body: JSON.stringify(body),
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

// Returns the draw as its author sees it.
export const toggleDrawCard = async (
	postId: number,
	drawId: number,
	index: number,
): Promise<PostDraw> => {
	const res = await apiFetch(`/posts/${postId}/draws/${drawId}/cards/${index}/toggle`, {
		method: "POST",
	});
	if (!res.ok) {
		const { errors } = await res.json();
		throw new ApiError(res.status, errors);
	}
	return res.json();
};

// Swaps an updated draw into a cached posts page. Cache entries under the same
// "posts" prefix that aren't a page of posts (a single post's details) pass through.
export function withUpdatedDraw(
	cached: PostsResponse | PostDetails | undefined,
	postId: number,
	draw: PostDraw,
): PostsResponse | PostDetails | undefined {
	if (!cached || !("posts" in cached)) return cached;
	return {
		...cached,
		posts: cached.posts.map((post) =>
			post.id === postId
				? { ...post, draws: post.draws.map((d) => (d.id === draw.id ? draw : d)) }
				: post,
		),
	};
}
