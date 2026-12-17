import {
	useMutation,
	useQuery,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import {
	createFileRoute,
	notFound,
	redirect,
	useNavigate,
} from "@tanstack/react-router";
import { useState } from "react";
import { addMentions } from "#/components/tiptap/tiptap-node/mention-node/mention";
import { ApiError } from "#/lib/api";
import { requireAuth } from "#/lib/auth-route";
import { pageTitle } from "#/lib/page-title";
import { forumCharactersQueryOptions, forumQueryOptions } from "#/queries/forums";
import { meQueryOptions } from "#/queries/me";
import { editPost, postQueryOptions } from "#/queries/posts";
import { threadQueryOptions } from "#/queries/threads";
import { useGameBarGame } from "#/stores/game-bar";
import { canChangePost } from "./-permissions";
import { changedPostedAs, postAsOfPost } from "./-post-as";
import { PostForm } from "./-post-form";
import { changedThreadOptions, type ThreadOptionsValues } from "./-thread-options";

export const Route = createFileRoute("/forums/edit-post/$postId")({
	params: {
		parse: (params) => ({ postId: Number(params.postId) }),
	},
	beforeLoad: (ctx) => {
		if (!Number.isInteger(ctx.params.postId) || ctx.params.postId < 1) {
			throw notFound();
		}
		return requireAuth(ctx);
	},
	loader: async ({ context, params }) => {
		const post = await context.queryClient
			.ensureQueryData(postQueryOptions(params.postId))
			.catch(() => {
				throw notFound();
			});
		const [thread, me] = await Promise.all([
			context.queryClient.ensureQueryData(threadQueryOptions(post.thread_id)),
			context.queryClient.ensureQueryData(meQueryOptions),
			context.queryClient.ensureQueryData(forumQueryOptions(post.forum_id)),
		]);
		if (!canChangePost(thread, post.author.id, me.id, "forum_edit")) {
			throw redirect({
				to: "/forums/thread/$threadId",
				params: { threadId: post.thread_id },
				search: { page: post.page },
				hash: `post-${post.id}`,
			});
		}
		return { title: `Edit Post: ${thread.title}` };
	},
	head: ({ loaderData }) => pageTitle(loaderData?.title),
	component: RouteComponent,
});

function RouteComponent() {
	const { postId } = Route.useParams();
	const { data: post } = useSuspenseQuery(postQueryOptions(postId));
	const { data: forum } = useSuspenseQuery(forumQueryOptions(post.forum_id));
	useGameBarGame(forum.game_id);
	const { data: thread } = useSuspenseQuery(threadQueryOptions(post.thread_id));
	const { data: me } = useSuspenseQuery(meQueryOptions);
	// The same query the form's picker runs, for telling whether the avatar moved.
	const { data: charactersData } = useQuery({
		...forumCharactersQueryOptions(forum.id, post.thread_id),
		enabled: post.author.id === me.id,
	});
	const navigate = useNavigate();
	const queryClient = useQueryClient();

	const [apiErrors, setApiErrors] = useState<string[]>([]);

	const mutation = useMutation({
		mutationFn: editPost,
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["posts", post.thread_id] });
			// Draws change the decks' remaining cards.
			queryClient.invalidateQueries({ queryKey: ["forums", post.forum_id, "decks"] });
			// Thread options changed: the details and the forum's thread lists. The
			// post's own details carry the webhook.
			queryClient.invalidateQueries({ queryKey: ["posts", postId, "details"] });
			// Awaited so the thread route's loader, which sets the tab title, sees the
			// renamed thread.
			return queryClient.invalidateQueries({ queryKey: ["threads"] });
		},
	});

	const defaultOptions: ThreadOptionsValues = {
		...thread.options,
		discord_webhook: post.discord_webhook ?? "",
	};

	return (
		<PostForm
			pageId="edit-post-page"
			headerTitle="Edit Post"
			headerSuffix={post.title}
			forum={forum}
			defaultTitle={post.title}
			defaultBody={post.body}
			showThreadOptions={post.is_first_post}
			defaultOptions={defaultOptions}
			permissions={thread.permissions}
			threadOptions={thread.options}
			// Only the author can add rolls and draws, moderators included.
			canAddAttachments={post.author.id === me.id}
			// Existing rolls are never removed, but new ones can be added, so the author
			// can roll in from the game bar's sheet.
			acceptSheetRolls={post.author.id === me.id}
			existingRolls={post.rolls}
			existingPoll={post.poll}
			showMinorEdit
			// Only the author can change who the post is as.
			showPostAs={post.author.id === me.id}
			postAsThreadId={post.thread_id}
			defaultPostedAs={post.posted_as}
			defaultPostedNpc={post.posted_npc}
			defaultContentNpcs={post.content_npcs}
			// Note recipients share the mentions' name lookup in the editor.
			defaultContentMentions={addMentions(post.content_mentions, post.note_recipients)}
			submitLabel="Save Post"
			apiErrors={apiErrors}
			isSubmitting={mutation.isPending}
			onSubmit={async (value, allowLeave) => {
				setApiErrors([]);
				try {
					await mutation.mutateAsync({
						post_id: postId,
						title: value.title,
						body: value.body,
						rolls: value.rolls,
						draws: value.draws,
						roll_visibility: value.rollVisibility,
						minor_edit: value.minorEdit,
						// Left out unless the selection moved, so a hidden picker or a
						// character no longer listed is never cleared by accident.
						...changedPostedAs(
							postAsOfPost(post),
							value.postedAs,
							charactersData?.characters ?? [],
						),
						thread_options: post.is_first_post
							? changedThreadOptions(defaultOptions, value.options)
							: undefined,
						poll: value.poll,
					});
					allowLeave();
					navigate({
						to: "/forums/thread/$threadId",
						params: { threadId: post.thread_id },
						search: { page: post.page },
						hash: `post-${postId}`,
					});
				} catch (exception) {
					if (exception instanceof ApiError) {
						setApiErrors(exception.errors.map((e) => e.detail));
					}
				}
			}}
		/>
	);
}
