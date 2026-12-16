import { useNavigate } from "@tanstack/react-router";
import type { JSONContent } from "@tiptap/core";
import { generateHTML } from "@tiptap/core";
import { Color } from "@tiptap/extension-color";
import { TaskList } from "@tiptap/extension-list";
import { Subscript } from "@tiptap/extension-subscript";
import { Superscript } from "@tiptap/extension-superscript";
import { TextAlign } from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import { Typography } from "@tiptap/extension-typography";
import { StarterKit } from "@tiptap/starter-kit";
import clsx from "clsx";
import {
	type MouseEvent,
	type ReactNode,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { trimTrailingEmptyParagraph } from "#/components/Editor";
import { sanitizeHtml } from "#/components/tiptap/sanitize-html";
import { FontFamily } from "#/components/tiptap/tiptap-extension/font-family-extension";
import { FontSize } from "#/components/tiptap/tiptap-extension/font-size-extension";
import { BannerHeading } from "#/components/tiptap/tiptap-extension/heading-extension";
import { SafeHighlight } from "#/components/tiptap/tiptap-extension/highlight-extension";
import { FloatImage } from "#/components/tiptap/tiptap-extension/image-extension";
import { isAllowedLinkUri } from "#/components/tiptap/tiptap-extension/link-options";
import { SafeOrderedList } from "#/components/tiptap/tiptap-extension/ordered-list-extension";
import { TaskItemReadOnly } from "#/components/tiptap/tiptap-extension/task-item-readonly";
import { Box } from "#/components/tiptap/tiptap-node/box-node/box-node-extension";
import {
	Column,
	Columns,
} from "#/components/tiptap/tiptap-node/columns-node/columns-node-extension";
import { HorizontalRule } from "#/components/tiptap/tiptap-node/horizontal-rule-node/horizontal-rule-node-extension";
import {
	type ContentMention,
	type MentionLookup,
	mentionLookup,
} from "#/components/tiptap/tiptap-node/mention-node/mention";
import { Mention } from "#/components/tiptap/tiptap-node/mention-node/mention-node-extension";
import { Note } from "#/components/tiptap/tiptap-node/note-node/note-node-extension";
import { NpcRoster } from "#/components/tiptap/tiptap-node/npc-roster-node/npc-roster-node-extension";
import {
	type SpeakerLookup,
	speakerLookup,
} from "#/components/tiptap/tiptap-node/npc-speaker-node/npc-speaker";
import { NpcSpeaker } from "#/components/tiptap/tiptap-node/npc-speaker-node/npc-speaker-node-extension";
import { Poll } from "#/components/tiptap/tiptap-node/poll-node/poll-node-extension";
import { Quote } from "#/components/tiptap/tiptap-node/quote-node/quote-node-extension";
import { Spoiler } from "#/components/tiptap/tiptap-node/spoiler-node/spoiler-node-extension";
import { TABLE_EXTENSIONS } from "#/components/tiptap/tiptap-node/table-node/table-node-extension";
import { Youtube } from "#/components/tiptap/tiptap-node/youtube-node/youtube-node-extension";
import { LazyZoommap } from "#/components/tiptap/tiptap-node/zoommap-node/LazyZoommap";
import {
	readZoommapElement,
	type ZoommapData,
} from "#/components/tiptap/tiptap-node/zoommap-node/zoommap";
import { Zoommap } from "#/components/tiptap/tiptap-node/zoommap-node/zoommap-node-extension";
import type { ContentNpc } from "#/queries/quick-npcs";
import "#/components/tiptap/tiptap-extension/font-faces";
import "#/components/tiptap/tiptap-extension/text-format.scss";
import "#/components/tiptap/tiptap-node/blockquote-node/blockquote-node.scss";
import "#/components/tiptap/tiptap-node/box-node/box-node.scss";
import "#/components/tiptap/tiptap-node/code-block-node/code-block-node.scss";
import "#/components/tiptap/tiptap-node/columns-node/columns-node.scss";
import "#/components/tiptap/tiptap-node/horizontal-rule-node/horizontal-rule-node.scss";
import "#/components/tiptap/tiptap-node/list-node/list-node.scss";
import "#/components/tiptap/tiptap-node/image-node/image-node.scss";
import "#/components/tiptap/tiptap-node/heading-node/heading-node.scss";
import "#/components/tiptap/tiptap-node/paragraph-node/paragraph-node.scss";
import "#/components/tiptap/tiptap-node/mention-node/mention-node.scss";
import "#/components/tiptap/tiptap-node/note-node/note-node.scss";
import "#/components/tiptap/tiptap-node/npc-roster-node/npc-roster-node.scss";
import "#/components/tiptap/tiptap-node/npc-speaker-node/npc-speaker-node.scss";
import "#/components/tiptap/tiptap-node/poll-node/poll-node.scss";
import "#/components/tiptap/tiptap-node/quote-node/quote-node.scss";
import "#/components/tiptap/tiptap-node/spoiler-node/spoiler-node.scss";
import "#/components/tiptap/tiptap-node/table-node/table-node.scss";
import "#/components/tiptap/tiptap-node/youtube-node/youtube-node.scss";
import "#/components/tiptap/tiptap-node/zoommap-node/zoommap-node.scss";

// Mirrors the extensions registered in #/components/Editor.tsx so read-only
// content renders as authored without mounting a ProseMirror view per message.
// `npcs` are the quick NPCs its speech and roster blocks name (the document holds
// only ids).
export const extensionsFor = (
	npcs: SpeakerLookup,
	users: MentionLookup,
	recipients: MentionLookup,
	author: string | null,
) => [
	StarterKit.configure({
		heading: false,
		horizontalRule: false,
		orderedList: false,
		link: {
			openOnClick: false,
			enableClickSelection: true,
			isAllowedUri: isAllowedLinkUri,
		},
	}),
	SafeOrderedList,
	BannerHeading,
	HorizontalRule,
	Note.configure({ recipients, author }),
	NpcSpeaker.configure({ npcs }),
	NpcRoster.configure({ npcs }),
	Quote,
	Spoiler,
	Youtube,
	Zoommap,
	Poll,
	Box,
	Columns,
	Column,
	...TABLE_EXTENSIONS,
	Mention.configure({ users }),
	TextAlign.configure({ types: ["heading", "paragraph"] }),
	TaskList,
	TaskItemReadOnly.configure({ nested: true }),
	TextStyle,
	Color,
	SafeHighlight,
	FontSize,
	FontFamily,
	FloatImage,
	Typography,
	Superscript,
	Subscript,
];

export function TiptapContent({
	content,
	className,
	npcs,
	mentions,
	noteRecipients,
	author,
	poll,
}: {
	content: JSONContent;
	className?: string;
	npcs?: readonly ContentNpc[];
	mentions?: readonly ContentMention[];
	// The post's `note_recipients`: who its notes are addressed to.
	noteRecipients?: readonly ContentMention[];
	// The post author's username, for the stub that stands in for a note the viewer
	// can't read.
	author?: string;
	// What fills the content's poll marker, when it has one. Only the thread page's
	// first post passes this; everywhere else the marker renders as nothing.
	poll?: ReactNode;
}) {
	const html = useMemo(
		() =>
			sanitizeHtml(
				generateHTML(
					trimTrailingEmptyParagraph(content),
					extensionsFor(
						speakerLookup(npcs),
						mentionLookup(mentions),
						mentionLookup(noteRecipients),
						author ?? null,
					),
				),
			),
		[content, npcs, mentions, noteRecipients, author],
	);
	// A fresh `{ __html }` object each render makes React reset the innerHTML, which
	// would detach the portalled poll and map slots.
	const innerHtml = useMemo(() => ({ __html: html }), [html]);

	// The poll marker is an empty slot in the static HTML; the poll is portalled into
	// it. The slot is found after each render of the HTML (a new string replaces the
	// whole DOM, and the slot with it).
	const containerRef = useRef<HTMLDivElement>(null);
	const [pollSlot, setPollSlot] = useState<Element | null>(null);
	const wantsPoll = poll !== undefined && poll !== null && poll !== false;
	// biome-ignore lint/correctness/useExhaustiveDependencies: html is the trigger, the slot is looked up in the DOM it produced
	useLayoutEffect(() => {
		setPollSlot(
			wantsPoll
				? (containerRef.current?.querySelector('[data-type="poll"]') ?? null)
				: null,
		);
	}, [html, wantsPoll]);

	// Every zoommap block is hydrated the same way: its static fallback carries the
	// data, and a lazy viewer is portalled in beside it.
	const [maps, setMaps] = useState<{ slot: Element; data: ZoommapData }[]>([]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: html is the trigger, the slots are looked up in the DOM it produced
	useLayoutEffect(() => {
		const found: { slot: Element; data: ZoommapData }[] = [];
		for (const slot of containerRef.current?.querySelectorAll(
			'[data-type="zoommap"]',
		) ?? []) {
			const data = readZoommapElement(slot);
			if (!data) continue;
			slot.setAttribute("data-hydrated", "");
			found.push({ slot, data });
		}
		setMaps(found);
	}, [html]);

	const navigate = useNavigate();

	// The HTML is static, so a mention is a plain anchor; a plain left-click on one
	// goes through the router instead of reloading the page. Modified clicks (new
	// tab, new window) are left to the browser.
	const followMention = (event: MouseEvent<HTMLDivElement>) => {
		if (
			event.defaultPrevented ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		) {
			return;
		}
		const link = (event.target as Element).closest<HTMLAnchorElement>(
			"a.mention[data-user-id]",
		);
		if (!link || !event.currentTarget.contains(link)) return;
		const userId = Number(link.dataset["userId"]);
		if (!Number.isInteger(userId) || userId < 1) return;
		event.preventDefault();
		void navigate({ to: "/user/$userId", params: { userId } });
	};

	return (
		<>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: delegates clicks from the real anchors inside, which stay keyboard-operable on their own */}
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: same, the anchors handle the keyboard */}
			<div
				ref={containerRef}
				className={clsx("tiptap-content ProseMirror", className)}
				onClick={followMention}
				// biome-ignore lint/security/noDangerouslySetInnerHtml: html is run through DOMPurify in sanitizeHtml
				dangerouslySetInnerHTML={innerHtml}
			/>
			{pollSlot && createPortal(poll, pollSlot)}
			{maps.map(({ slot, data }, index) =>
				createPortal(<LazyZoommap {...data} />, slot, `zoommap-${index}`),
			)}
		</>
	);
}
