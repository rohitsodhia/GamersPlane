import { useForm, useStore } from "@tanstack/react-form";
import {
	useMutation,
	useQueries,
	useQuery,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import {
	createFileRoute,
	Link,
	notFound,
	redirect,
	useNavigate,
} from "@tanstack/react-router";
import type { JSONContent } from "@tiptap/core";
import clsx from "clsx";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { ActionsMenu, type MenuAction } from "#/components/ActionsMenu";
import { ConfirmDialog } from "#/components/ConfirmDialog";
import Editor, {
	emptyContent,
	isContentEmpty,
	trimTrailingEmptyParagraph,
} from "#/components/Editor";
import { InactiveMarker } from "#/components/InactiveMarker";
import LockIcon from "#/components/LockIcon";
import Paginate from "#/components/Paginate";
import PinIcon from "#/components/PinIcon";
import { ReportDialog } from "#/components/ReportDialog";
import { SubscribeToggle } from "#/components/SubscribeToggle";
import { TiptapContent } from "#/components/TiptapContent";
import {
	addMentions,
	type ContentMention,
} from "#/components/tiptap/tiptap-node/mention-node/mention";
import { dropUnreadableNotes } from "#/components/tiptap/tiptap-node/note-node/note";
import { flattenNpcBlocks } from "#/components/tiptap/tiptap-node/npc-speaker-node/npc-speaker";
import { contentHasPoll } from "#/components/tiptap/tiptap-node/poll-node/poll-node-extension";
import { ApiError } from "#/lib/api";
import { PAGINATE_PER_PAGE } from "#/lib/config";
import { formatDateTime } from "#/lib/format-date";
import { pageHead } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { usePrependScrollAnchor } from "#/lib/use-prepend-scroll-anchor";
import { useScrollToHash } from "#/lib/use-scroll-to-hash";
import { useUnsavedChangesWarning } from "#/lib/use-unsaved-changes-warning";
import {
	forumBreadcrumbsQueryOptions,
	forumCharactersQueryOptions,
	forumDecksQueryOptions,
} from "#/queries/forums";
import { meFullQueryOptions, type PostSide } from "#/queries/me";
import {
	createPost,
	deletePost,
	fetchPostsPageOf,
	type Post,
	postsQueryOptions,
} from "#/queries/posts";
import {
	markThreadUnread,
	recordThreadRead,
	type ThreadOptionsUpdate,
	threadQueryOptions,
	updateThread,
} from "#/queries/threads";
import { useAuthStore } from "#/stores/auth";
import { useGameBarGame } from "#/stores/game-bar";
import {
	type Attachments,
	attachmentAccess,
	attachmentErrors,
	buildAttachmentPayload,
	emptyAttachments,
	rollsBlockedReason,
} from "./-attachment-rows";
import { Breadcrumbs } from "./-breadcrumbs";
import ChatPoint from "./-chat-point";
import { canChangePost, canWrite } from "./-permissions";
import {
	defaultPostAs,
	npcLibraryOf,
	PLAYER,
	type PostAsValue,
	postAsPayload,
} from "./-post-as";
import { PostAsPicker } from "./-post-as-picker";
import { PostAttachmentsEditor } from "./-post-attachments";
import { PostDrawList } from "./-post-draw-list";
import { PostRollList } from "./-post-roll-list";
import { ThreadLoadEdge } from "./-thread-load-edge";
import { ThreadPoll } from "./-thread-poll";
import {
	extendRange,
	type LoadDirection,
	type PageRange,
	rangePages,
	threadPostIndex,
} from "./-thread-range";
import { useSheetRollTarget } from "./-use-sheet-roll-target";
import styles from "./thread.$threadId.module.css";

export const Route = createFileRoute("/forums/thread/$threadId")({
	params: {
		parse: (params) => ({ threadId: Number(params.threadId) }),
	},
	validateSearch: z.object({
		view: z.enum(["new-post"]).optional(),
		page: z.number().optional(),
		// The old site's post links (`?p={postId}#p{postId}`) named the post, not
		// its page.
		p: z.number().optional(),
	}),
	beforeLoad: ({ params }) => {
		if (!Number.isInteger(params.threadId) || params.threadId < 0) throw notFound();
	},
	// `page` is left out on purpose: the URL follows the page in view as the reader
	// scrolls, and a changed dep makes the router suspend the route and hide the
	// posts while the loader re-runs.
	loaderDeps: ({ search }) => ({
		view: search.view,
		postId: search.p,
	}),
	loader: async ({ context, params, deps, location }) => {
		const page = Number((location.search as { page?: unknown }).page) || 1;
		if (deps.postId !== undefined) {
			const postsPage = await fetchPostsPageOf(params.threadId, deps.postId).catch(
				() => null,
			);
			if (postsPage) {
				// The redirect lands on this page; don't fetch it twice.
				context.queryClient.setQueryData(
					postsQueryOptions(params.threadId, postsPage.page).queryKey,
					postsPage,
				);
			}
			throw redirect({
				to: "/forums/thread/$threadId",
				params: { threadId: params.threadId },
				search: postsPage ? { page: postsPage.page } : {},
				hash: `post-${deps.postId}`,
				replace: true,
			});
		}

		const wantsNewPost = deps.view === "new-post";
		// The unread position changes as the user reads, so a jump to the first
		// new post must not use cached details.
		const thread = await (wantsNewPost
			? context.queryClient.fetchQuery({
					...threadQueryOptions(params.threadId),
					staleTime: 0,
				})
			: context.queryClient.ensureQueryData(threadQueryOptions(params.threadId))
		).catch(() => {
			throw notFound();
		});

		if (wantsNewPost) {
			// Drops `view`; with nothing unread (including guests) it lands on the
			// last post.
			const page = thread.first_unread_page ?? thread.last_page;
			const postId = thread.first_unread_post_id ?? thread.last_post_id;
			throw redirect({
				to: "/forums/thread/$threadId",
				params: { threadId: params.threadId },
				search: page > 1 ? { page } : {},
				hash: `post-${postId}`,
				replace: true,
			});
		}

		await Promise.all([
			context.queryClient.ensureQueryData(
				forumBreadcrumbsQueryOptions(thread.forum_id),
			),
			context.queryClient.ensureQueryData(postsQueryOptions(params.threadId, page)),
		]);
		return { title: thread.title, description: thread.summary };
	},
	head: ({ loaderData }) => pageHead(loaderData?.title, loaderData?.description),
	component: RouteComponent,
});

type PageEntry = {
	page: number;
	posts: Post[] | undefined;
	isPending: boolean;
	isError: boolean;
	retry: () => void;
};

function getPostSideClass(postSide: PostSide, index: number) {
	const side = postSide === "c" ? (index % 2 === 0 ? "l" : "r") : postSide;
	return side === "l" ? "post-left" : "post-right";
}

function PostItem({
	post,
	sideClass,
	threadId,
	page,
	isFirstPost,
	canWrite,
	canEdit,
	canDelete,
	isAuthor,
	canReport,
	canToggleDraws,
	onQuote,
	onDelete,
	onMarkUnread,
	poll,
}: {
	post: Post;
	// The thread's poll, for a first post whose body marks where it goes.
	poll?: ReactNode;
	sideClass: string;
	threadId: number;
	page: number;
	isFirstPost: boolean;
	// Quoting fills in the reply form, so it needs write.
	canWrite: boolean;
	canEdit: boolean;
	canDelete: boolean;
	// The viewer wrote the post: they see every drawn card.
	isAuthor: boolean;
	canReport: boolean;
	// Revealing or hiding cards: not allowed in a locked thread without moderating.
	canToggleDraws: boolean;
	onQuote: (post: Post) => void;
	onDelete: (post: Post) => void;
	// Only passed for the thread's last post.
	onMarkUnread?: () => void;
}) {
	const navigate = useNavigate();
	const [confirmingDelete, setConfirmingDelete] = useState(false);
	const [reporting, setReporting] = useState(false);
	const menuActions: MenuAction[] = [];
	if (onMarkUnread) {
		menuActions.push({ label: "Mark as unread", onAction: onMarkUnread });
	}
	if (canEdit) {
		menuActions.push({
			label: "Edit",
			onAction: () =>
				navigate({ to: "/forums/edit-post/$postId", params: { postId: post.id } }),
		});
	}
	if (canDelete) {
		menuActions.push({ label: "Delete", onAction: () => setConfirmingDelete(true) });
	}
	if (canReport) {
		menuActions.push({ label: "Report", onAction: () => setReporting(true) });
	}
	const postedAs = post.posted_as;
	// A quick NPC takes the same slots as a character, with no sheet to link to.
	const postedNpc = post.posted_npc;
	const asName = postedAs?.name ?? postedNpc?.name;
	const asAvatar = postedAs?.avatar ?? postedNpc?.image ?? null;
	return (
		<div id={`post-${post.id}`} className={`${styles.post} ${styles[sideClass] ?? ""}`}>
			<div className={styles["post-author"]}>
				{asAvatar ? (
					// The character takes the avatar slot; the user's sits on its corner.
					<div className={styles["avatar-stack"]}>
						{postedAs?.can_view ? (
							<Link to="/characters/$characterId" params={{ characterId: postedAs.id }}>
								<img src={asAvatar} alt={asName} className={styles["user-avatar"]} />
							</Link>
						) : (
							<img src={asAvatar} alt={asName} className={styles["user-avatar"]} />
						)}
						<Link
							to="/user/$userId"
							params={{ userId: post.author.id }}
							className={styles["avatar-corner"]}
						>
							<img src={post.author.avatar} alt={post.author.username} />
						</Link>
					</div>
				) : (
					<Link
						to="/user/$userId"
						params={{ userId: post.author.id }}
						className={clsx("username", styles["avatar-link"])}
					>
						<img
							src={post.author.avatar}
							alt={post.author.username}
							className={styles["user-avatar"]}
						/>
					</Link>
				)}
				<div className={styles["author-names"]}>
					{asName && (
						<div className={styles["character-name"]}>
							{postedAs?.can_view ? (
								<Link
									to="/characters/$characterId"
									params={{ characterId: postedAs.id }}
								>
									{postedAs.name}
								</Link>
							) : (
								asName
							)}
						</div>
					)}
					<div className={styles["author-name"]}>
						<Link
							to="/user/$userId"
							params={{ userId: post.author.id }}
							className={clsx("username", asName && styles["author-username"])}
						>
							{post.author.username}
						</Link>
						<InactiveMarker lastActivity={post.author.last_activity} />
					</div>
				</div>
			</div>
			<div className={styles["post-content"]}>
				<ChatPoint className={styles["chat-point"]} />
				<div className={styles["post-bubble"]}>
					<div className={styles["post-header"]}>
						<Link
							to="/forums/thread/$threadId"
							params={{ threadId }}
							search={{ page }}
							hash={`post-${post.id}`}
							className={clsx(
								styles["post-title"],
								!isFirstPost && styles["reply-title"],
							)}
						>
							{post.title}
						</Link>
						<span className={styles["post-datestamp"]}>
							{formatDateTime(post.datestamp)}
						</span>
					</div>
					<TiptapContent
						content={post.body}
						className="post-body"
						npcs={post.content_npcs}
						mentions={post.content_mentions}
						noteRecipients={post.note_recipients}
						author={post.author.username}
						poll={poll}
					/>
					<PostRollList rolls={post.rolls} />
					<PostDrawList
						postId={post.id}
						threadId={threadId}
						draws={post.draws}
						isAuthor={isAuthor}
						canToggle={canToggleDraws}
					/>
				</div>
				<div className={styles["post-actions"]}>
					{canWrite && (
						<button type="button" className="quote-post" onClick={() => onQuote(post)}>
							Quote
						</button>
					)}
					<ActionsMenu label="Post actions" actions={menuActions} />
				</div>
			</div>
			{canDelete && (
				<ConfirmDialog
					isOpen={confirmingDelete}
					onOpenChange={setConfirmingDelete}
					message={
						isFirstPost
							? "Are you sure you want to delete this thread? This will delete the entire thread and all of its posts."
							: "Are you sure you want to delete this post?"
					}
					onConfirm={() => onDelete(post)}
				/>
			)}
			{canReport && (
				<ReportDialog
					isOpen={reporting}
					onOpenChange={setReporting}
					targetType="post"
					targetId={post.id}
					targetLabel="this post"
				/>
			)}
		</div>
	);
}

function RouteComponent() {
	const { threadId } = Route.useParams();
	const { page: searchPage } = Route.useSearch();
	const { data: thread } = useSuspenseQuery(threadQueryOptions(threadId));
	const { data: breadcrumbs } = useSuspenseQuery(
		forumBreadcrumbsQueryOptions(thread.forum_id),
	);
	useGameBarGame(breadcrumbs.game_id);
	// `basePage` is where the view started (the URL's page or the paginator's pick);
	// `range` is the pages loaded around it, and `viewPage` the one being read.
	const [basePage, setBasePage] = useState(searchPage ?? 1);
	const [range, setRange] = useState<PageRange>({ first: basePage, last: basePage });
	const [viewPage, setViewPage] = useState(basePage);
	const [autoLoad, setAutoLoad] = useState(false);
	const [scrollToTop, setScrollToTop] = useState(false);
	// Whether the URL already got its one history entry for this stretch of
	// scrolling, so Back returns to the page the reader arrived on.
	const [viewPushed, setViewPushed] = useState(false);
	const resetTo = (page: number) => {
		setBasePage(page);
		setRange({ first: page, last: page });
		setViewPage(page);
		setAutoLoad(false);
		setViewPushed(false);
	};
	// The search param can change without a remount (e.g. a redirect or a post
	// link on this same thread), so follow it.
	const [prevSearchPage, setPrevSearchPage] = useState(searchPage);
	if (searchPage !== prevSearchPage) {
		setPrevSearchPage(searchPage);
		// The URL following the page in view (or the paginator's pick) lands on
		// `viewPage` and must keep the loaded pages.
		if ((searchPage ?? 1) !== viewPage) {
			resetTo(searchPage ?? 1);
			setScrollToTop(true);
		}
	}
	// Back and Forward restore the offset saved while several pages were loaded,
	// which is meaningless once the view is a single page. The router restores it
	// after the render, so this waits a frame to land after it.
	useEffect(() => {
		if (!scrollToTop) return;
		setScrollToTop(false);
		if (window.location.hash) return;
		requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }));
	}, [scrollToTop]);
	const {
		data: { posts: basePosts, count },
	} = useSuspenseQuery(postsQueryOptions(threadId, basePage));
	const numPages = Math.ceil(count / PAGINATE_PER_PAGE);
	const extraPages = rangePages(range).filter((page) => page !== basePage);
	const extraResults = useQueries({
		queries: extraPages.map((page) => postsQueryOptions(threadId, page)),
	});
	const pageEntries: PageEntry[] = rangePages(range).map((page) => {
		if (page === basePage) {
			return {
				page,
				posts: basePosts,
				isPending: false,
				isError: false,
				retry: () => {},
			};
		}
		const result = extraResults[extraPages.indexOf(page)];
		return {
			page,
			posts: result?.data?.posts,
			isPending: result === undefined || result.isPending,
			isError: result?.isError === true && result.data === undefined,
			retry: () => {
				result?.refetch();
			},
		};
	});
	const loadedPages = pageEntries.flatMap((entry) =>
		entry.posts ? [{ page: entry.page, posts: entry.posts }] : [],
	);
	const allPosts = loadedPages.flatMap((entry) => entry.posts);
	const firstEntry = pageEntries[0];
	const lastEntry = pageEntries[pageEntries.length - 1];

	const loadAdjacent = (direction: LoadDirection) => {
		setAutoLoad(true);
		const edge = direction === "previous" ? firstEntry : lastEntry;
		if (edge.isPending || edge.isError) return;
		setRange((current) => extendRange(current, direction, numPages));
	};

	const queryClient = useQueryClient();
	const navigate = useNavigate();
	useScrollToHash([basePosts]);

	const postsRef = useRef<HTMLDivElement>(null);
	usePrependScrollAnchor(postsRef, loadedPages[0]?.posts[0]?.id);

	const syncViewPage = (page: number) => {
		if (page === viewPage) return;
		setViewPage(page);
		setViewPushed(true);
		navigate({
			to: "/forums/thread/$threadId",
			params: { threadId },
			search: (prev) => ({ ...prev, page }),
			hash: undefined,
			replace: viewPushed,
			resetScroll: false,
		});
	};
	const syncViewPageRef = useRef(syncViewPage);
	useEffect(() => {
		syncViewPageRef.current = syncViewPage;
	});
	const loadedPageCount = loadedPages.length;
	useEffect(() => {
		const container = postsRef.current;
		if (!container || loadedPageCount < 2) return;
		// The page being read is the last one whose top is above a line near the top
		// of the screen. Unlike watching a thin band, this still picks a page when the
		// line falls in the footer or a fast scroll skipped a page.
		let frame = 0;
		const update = () => {
			const line = window.innerHeight * 0.3;
			let reading: number | undefined;
			for (const element of container.querySelectorAll<HTMLElement>("[data-page]")) {
				if (element.getBoundingClientRect().top <= line) {
					reading = Number(element.dataset["page"]);
				}
			}
			if (reading !== undefined) syncViewPageRef.current(reading);
		};
		const onScroll = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(update);
		};
		window.addEventListener("scroll", onScroll, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("scroll", onScroll);
		};
	}, [loadedPageCount]);

	const loggedIn = useAuthStore((state) => !!state.token);

	const invalidateReadState = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: ["threads"] }),
			queryClient.invalidateQueries({ queryKey: ["forums"] }),
		]);

	// Record what the user has seen, once per (thread, page) view. The set keeps
	// refetches of the details (e.g. after mark-unread) from firing it again and
	// undoing the change. It fires for every loaded page, even one already read,
	// because the server also dismisses the user's mention notifications for the
	// page's posts; the read point itself never moves backwards, so a read page
	// is harmless to send.
	const recordedRef = useRef(new Set<string>());
	const loadedPostsKey = loadedPages
		.map((entry) => `${entry.page}:${entry.posts.map((post) => post.id).join(",")}`)
		.join(";");
	useEffect(() => {
		if (!loggedIn || loadedPostsKey === "") return;
		for (const loaded of loadedPostsKey.split(";")) {
			const [page, ids] = loaded.split(":");
			const key = `${threadId}:${page}`;
			if (recordedRef.current.has(key) || !ids) continue;
			recordedRef.current.add(key);
			const postIds = ids.split(",").map(Number);
			recordThreadRead(threadId, postIds[postIds.length - 1], postIds)
				.then(() =>
					Promise.all([
						queryClient.invalidateQueries({ queryKey: ["threads"] }),
						queryClient.invalidateQueries({ queryKey: ["forums"] }),
						queryClient.invalidateQueries({ queryKey: ["me", "notifications"] }),
					]),
				)
				.catch(() => {});
		}
	}, [loggedIn, threadId, loadedPostsKey, queryClient]);

	const markUnreadMutation = useMutation({
		mutationFn: () => {
			// The details refetch below must not read as "this page is newly seen".
			recordedRef.current.add(`${threadId}:${numPages}`);
			return markThreadUnread(threadId);
		},
		onSuccess: async () => {
			await invalidateReadState();
			navigate({ to: "/forums/{-$forumId}", params: { forumId: thread.forum_id } });
		},
	});

	const deleteMutation = useMutation({
		mutationFn: deletePost,
		onSuccess: (_data, postId) => {
			if (postId === thread.first_post_id) {
				navigate({ to: "/forums/{-$forumId}", params: { forumId: thread.forum_id } });
			} else {
				queryClient.invalidateQueries({ queryKey: ["posts", threadId] });
			}
		},
	});

	const { data: me } = useQuery({ ...meFullQueryOptions, enabled: loggedIn });
	const postSide: PostSide = me?.postSide ?? "r";

	const firstPost = allPosts.find((post) => post.id === thread.first_post_id);

	// The poll shows inside the first post when its body marks a spot for it; with no
	// marker, or when the first post isn't on this page, it stays above the posts.
	const threadPoll = thread.poll && (
		<ThreadPoll
			threadId={threadId}
			poll={thread.poll}
			locked={thread.options.locked}
			loggedIn={loggedIn}
		/>
	);
	const pollInFirstPost = thread.poll != null && contentHasPoll(firstPost?.body);

	const isModerator = thread.permissions.includes("forum_moderate");
	const [modError, setModError] = useState<string | null>(null);
	const modMutation = useMutation({
		mutationFn: (options: ThreadOptionsUpdate) => updateThread(threadId, options),
		onMutate: () => setModError(null),
		onSuccess: () =>
			Promise.all([
				// The thread details (locking gates replying and editing) and the lists.
				queryClient.invalidateQueries({ queryKey: ["threads"] }),
				queryClient.invalidateQueries({ queryKey: ["forums"] }),
			]),
		onError: (exception) =>
			setModError(
				exception instanceof ApiError
					? exception.errors.map((e) => e.detail).join(" ")
					: "Couldn't update the thread.",
			),
	});

	const userCanWrite = canWrite(thread);
	const canToggleDraws =
		!thread.options.locked || thread.permissions.includes("forum_moderate");

	const hbMarginedHeader = useHbMargined<HTMLHeadingElement>();
	const hbMarginedReply = useHbMargined<HTMLHeadingElement>();

	const [replyErrors, setReplyErrors] = useState<string[]>([]);

	const replyMutation = useMutation({
		mutationFn: createPost,
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["posts", threadId] });
			queryClient.invalidateQueries({
				queryKey: threadQueryOptions(threadId).queryKey,
			});
			queryClient.invalidateQueries({ queryKey: ["forums"] });
		},
	});

	const quickReplyRef = useRef<HTMLFormElement>(null);
	// Users named in the posts quoted into the reply, so their chips show names.
	const [quotedMentions, setQuotedMentions] = useState<ContentMention[]>([]);

	const [attachments, setAttachments] = useState<Attachments>(emptyAttachments);
	const [attachmentsOpen, setAttachmentsOpen] = useState(false);
	const [showAttachmentErrors, setShowAttachmentErrors] = useState(false);
	const access = attachmentAccess(thread.options, thread.permissions);
	const { data: decksData } = useQuery({
		...forumDecksQueryOptions(thread.forum_id),
		enabled: userCanWrite && access.draws,
	});
	const decks = access.draws ? (decksData ?? []) : [];
	const attachmentRowErrors = attachmentErrors(attachments, access, decks);
	const hasAttachmentUI = access.rolls || (access.draws && decks.length > 0);
	const attachmentCount = attachments.rolls.length + attachments.draws.length;
	// Rolls clicked on the game bar's character sheet land here as prefilled rows.
	const rollHighlight = useSheetRollTarget({
		enabled: userCanWrite,
		attachments,
		onAttachmentsChange: setAttachments,
		blockedReason: rollsBlockedReason(thread.options, thread.permissions),
		reveal: () => setAttachmentsOpen(true),
	});

	// Undefined until the user picks, so the thread's default applies until then.
	// Kept after a post (the form's reset doesn't touch it).
	const { data: charactersData } = useQuery({
		...forumCharactersQueryOptions(thread.forum_id, threadId),
		enabled: userCanWrite,
	});
	const [pickedPostAs, setPickedPostAs] = useState<PostAsValue | undefined>(undefined);
	const postAs =
		pickedPostAs ?? (charactersData ? defaultPostAs(charactersData) : PLAYER);
	const npcLibrary = charactersData ? npcLibraryOf(charactersData) : null;
	// Bumped after each reply to remount the picker, clearing its filter text.
	const [postAsPickerKey, setPostAsPickerKey] = useState(0);

	const replyTitle = thread.title.startsWith("Re: ")
		? thread.title
		: `Re: ${thread.title}`;
	const replyForm = useForm({
		defaultValues: {
			body: emptyContent,
		},
		onSubmit: async ({ value, formApi }) => {
			setReplyErrors([]);
			if (Object.keys(attachmentRowErrors).length > 0) {
				setShowAttachmentErrors(true);
				setAttachmentsOpen(true);
				setReplyErrors(["Fix the problems under Add rolls / draws before posting."]);
				return;
			}
			try {
				await replyMutation.mutateAsync({
					thread_id: threadId,
					title: replyTitle,
					body: value.body,
					...postAsPayload(postAs),
					...buildAttachmentPayload(attachments, access),
				});
				formApi.reset();
				setAttachments(emptyAttachments);
				setAttachmentsOpen(false);
				setShowAttachmentErrors(false);
				setPostAsPickerKey((key) => key + 1);
			} catch (exception) {
				if (exception instanceof ApiError) {
					setReplyErrors(exception.errors.map((e) => e.detail));
				}
			}
		},
	});
	const replyDirty = useStore(replyForm.store, (state) => !state.isDefaultValue);
	const { modal: unsavedChangesModal } = useUnsavedChangesWarning(replyDirty);

	const handleQuote = (post: Post) => {
		// Speech blocks are flattened: a quote is a reference, and mustn't carry
		// NPC ids the quoter may not be allowed to use.
		// Notes too: the quote is read by everyone, so it keeps only the notes the
		// quoter was meant to read (all of them for a GM or moderator).
		const quotedBody = trimTrailingEmptyParagraph({
			...post.body,
			content: dropUnreadableNotes(
				flattenNpcBlocks(post.body.content ?? [], post.content_npcs),
				{ userId: me?.id ?? null, seesAllNotes: thread.sees_all_notes },
			),
		});
		const quoteNode: JSONContent = {
			type: "quote",
			attrs: { quotee: post.author.username },
			content:
				quotedBody.content && quotedBody.content.length > 0
					? quotedBody.content
					: [{ type: "paragraph" }],
		};

		// Note recipients share the mentions' name lookup in the editor.
		setQuotedMentions((quoted) =>
			addMentions(addMentions(quoted, post.content_mentions), post.note_recipients),
		);
		replyForm.setFieldValue("body", (current) => {
			const base = isContentEmpty(current) ? emptyContent : current;
			// Always follow the quote with a real (not just tiptap's implicit
			// trailing-node) empty paragraph so there's a normal text position
			// to place the cursor at, outside the quote's isolating boundary.
			return {
				...base,
				content: [...(base.content ?? []), quoteNode, { type: "paragraph" }],
			};
		});

		quickReplyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
	};

	const modActions = isModerator && (
		<div className={styles["mod-actions"]}>
			<button
				type="button"
				aria-pressed={thread.options.sticky}
				disabled={modMutation.isPending}
				onClick={() => modMutation.mutate({ sticky: !thread.options.sticky })}
			>
				<PinIcon title={thread.options.sticky ? "Unsticky thread" : "Sticky thread"} />
			</button>
			<button
				type="button"
				aria-pressed={thread.options.locked}
				disabled={modMutation.isPending}
				onClick={() => modMutation.mutate({ locked: !thread.options.locked })}
			>
				<LockIcon title={thread.options.locked ? "Unlock thread" : "Lock thread"} />
			</button>
		</div>
	);

	return (
		<div className={styles["thread-page"]}>
			{unsavedChangesModal}
			<h1 className="headerbar" ref={hbMarginedHeader.ref}>
				{thread.title}
			</h1>

			<div style={{ marginInline: hbMarginedHeader.margin }}>
				<div className={styles["thread-menu"]}>
					<div className={styles["menu-row"]}>
						<Breadcrumbs forum={breadcrumbs} />
						{modActions}
					</div>
					<div className={styles["menu-row"]}>
						<div className={styles["guidelines"]}>
							Be sure to read and follow the{" "}
							<Link to="/community-guidelines">community guidelines</Link>.
						</div>
						<div className={clsx("thread-pagination", styles["menu-pagination"])}>
							<Paginate numItems={count} current={viewPage} onPageChange={resetTo} />
						</div>
					</div>
				</div>
				{modError && <div className="error">{modError}</div>}

				{thread.poll && !pollInFirstPost && threadPoll}

				{deleteMutation.isError && (
					<div className="error" role="alert">
						{deleteMutation.error instanceof ApiError
							? deleteMutation.error.errors.map((e) => e.detail).join(" ")
							: "Couldn't delete the post."}
					</div>
				)}

				<ThreadLoadEdge
					direction="previous"
					hasMore={range.first > 1 && !firstEntry.isError}
					isLoading={firstEntry.isPending}
					autoLoad={autoLoad}
					onLoad={() => loadAdjacent("previous")}
				/>

				<div className={styles["thread-posts"]} ref={postsRef}>
					{pageEntries.map((entry) => {
						if (entry.isPending) return null;
						return (
							<div key={entry.page} data-page={entry.page}>
								{entry.isError && (
									<div className={clsx("error", styles["page-retry"])} role="alert">
										Couldn't load page {entry.page}.
										<button type="button" onClick={entry.retry}>
											Retry
										</button>
									</div>
								)}
								{entry.posts?.map((post, index) => (
									<PostItem
										key={post.id}
										post={post}
										sideClass={getPostSideClass(
											postSide,
											threadPostIndex(entry.page, index, PAGINATE_PER_PAGE),
										)}
										threadId={threadId}
										page={entry.page}
										isFirstPost={post.id === thread.first_post_id}
										canWrite={userCanWrite}
										canEdit={canChangePost(
											thread,
											post.author.id,
											me?.id,
											"forum_edit",
										)}
										canDelete={canChangePost(
											thread,
											post.author.id,
											me?.id,
											post.id === thread.first_post_id
												? "forum_delete_thread"
												: "forum_delete",
										)}
										isAuthor={me !== undefined && post.author.id === me.id}
										canReport={me !== undefined && post.author.id !== me.id}
										canToggleDraws={canToggleDraws}
										onQuote={handleQuote}
										poll={
											post.id === thread.first_post_id && pollInFirstPost
												? threadPoll
												: undefined
										}
										onDelete={(post) => deleteMutation.mutate(post.id)}
										onMarkUnread={
											loggedIn &&
											entry.page >= numPages &&
											index === (entry.posts?.length ?? 0) - 1
												? () => markUnreadMutation.mutate()
												: undefined
										}
									/>
								))}
							</div>
						);
					})}
				</div>

				<ThreadLoadEdge
					direction="more"
					hasMore={range.last < numPages && !lastEntry.isError}
					isLoading={lastEntry.isPending}
					autoLoad={autoLoad}
					onLoad={() => loadAdjacent("more")}
				/>

				<div className={styles["thread-footer"]}>
					{modActions}
					<div className={styles["menu-row"]}>
						<Breadcrumbs forum={breadcrumbs} />
						<div className={clsx("thread-pagination", styles["menu-pagination"])}>
							<Paginate numItems={count} current={viewPage} onPageChange={resetTo} />
						</div>
					</div>
					{loggedIn && (
						<div className={styles["subscription-links"]}>
							<SubscribeToggle
								kind="thread"
								id={thread.id}
								subscribed={thread.subscribed}
							/>
						</div>
					)}
				</div>
			</div>

			{userCanWrite && (
				<>
					<h2 className="headerbar hb-dark" ref={hbMarginedReply.ref}>
						Quick Reply
					</h2>
					<form
						className={styles["quick-reply-form"]}
						ref={quickReplyRef}
						style={{ marginInline: hbMarginedReply.margin }}
						onSubmit={(e) => {
							e.preventDefault();
							replyForm.handleSubmit();
						}}
					>
						{replyErrors.length > 0 && (
							<div className="banner error-banner">
								<ul>
									{replyErrors.map((error) => (
										<li key={error}>{error}</li>
									))}
								</ul>
							</div>
						)}

						{charactersData &&
							(charactersData.characters.length > 0 ||
								charactersData.npcs.length > 0 ||
								npcLibrary !== null) && (
								<div className={styles["quick-reply-post-as"]}>
									<span id="quick-reply-post-as-label">Post as:</span>
									<PostAsPicker
										key={postAsPickerKey}
										labelId="quick-reply-post-as-label"
										characters={charactersData.characters}
										npcs={charactersData.npcs}
										npcLibrary={npcLibrary}
										viewer={me}
										value={postAs}
										onChange={setPickedPostAs}
									/>
								</div>
							)}

						{/* An empty message just keeps the Post button disabled (below); there's
						    nothing else on the field to explain. */}
						<replyForm.Field name="body">
							{(field) => (
								<Editor
									id={field.name}
									value={field.state.value}
									onBlur={field.handleBlur}
									onChange={(value) => field.handleChange(value)}
									npcLibrary={npcLibrary}
									mentions
									contentMentions={quotedMentions}
								/>
							)}
						</replyForm.Field>

						{hasAttachmentUI && (
							<div className={styles["quick-reply-attachments"]}>
								<button
									type="button"
									aria-expanded={attachmentsOpen}
									onClick={() => setAttachmentsOpen((open) => !open)}
								>
									{attachmentsOpen ? "Hide rolls / draws" : "Add rolls / draws"}
									{attachmentCount > 0 && ` (${attachmentCount})`}
								</button>
								{attachmentsOpen && (
									<PostAttachmentsEditor
										value={attachments}
										onChange={setAttachments}
										access={access}
										decks={decks}
										showErrors={showAttachmentErrors}
										highlight={rollHighlight}
									/>
								)}
							</div>
						)}

						<replyForm.Subscribe
							selector={(state) =>
								state.canSubmit && !isContentEmpty(state.values.body)
							}
						>
							{(canSubmit) => (
								<div className="align-center">
									<button
										type="submit"
										disabled={!canSubmit || replyMutation.isPending}
										className="skew-btn"
									>
										Post
									</button>
								</div>
							)}
						</replyForm.Subscribe>
					</form>
				</>
			)}
		</div>
	);
}
