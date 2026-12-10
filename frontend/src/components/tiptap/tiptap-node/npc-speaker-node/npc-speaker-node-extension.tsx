import { useQuery } from "@tanstack/react-query";
import type { CommandProps } from "@tiptap/core";
import { Fragment, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { NodeViewProps } from "@tiptap/react";
import {
	mergeAttributes,
	Node,
	NodeViewContent,
	NodeViewWrapper,
	ReactNodeViewRenderer,
} from "@tiptap/react";
import { createContext, useContext, useRef, useState } from "react";
import { NpcChooser } from "#/components/NpcChooser";
import { closestNode } from "#/components/tiptap/tiptap-extension/closest-node";
import {
	type ContentNpc,
	type NpcLibrary,
	npcsQueryOptions,
} from "#/queries/quick-npcs";
import {
	findSpeaker,
	initialOf,
	type SpeakerDisplay,
	type SpeakerLookup,
	speakerFor,
} from "./npc-speaker";

export const NPC_SPEAKER_VARIANTS = [
	{ key: "block", label: "Block" },
	{ key: "bubble", label: "Bubble" },
] as const;

export type NpcSpeakerVariantKey = (typeof NPC_SPEAKER_VARIANTS)[number]["key"];

const NPC_SPEAKER_VARIANT_KEYS: ReadonlySet<unknown> = new Set(
	NPC_SPEAKER_VARIANTS.map((v) => v.key),
);

export function isNpcSpeakerVariantKey(value: unknown): value is NpcSpeakerVariantKey {
	return NPC_SPEAKER_VARIANT_KEYS.has(value);
}

export interface NpcSpeakerOptions {
	HTMLAttributes: Record<string, unknown>;
	// Read-only rendering (`generateHTML`): the NPCs the document's blocks name, by
	// id. The document itself only ever holds the id.
	npcs: SpeakerLookup;
}

declare module "@tiptap/core" {
	interface Commands<ReturnType> {
		npcSpeaker: {
			/**
			 * Inserts at an empty cursor; otherwise wraps the selection. Speech blocks never
			 * nest: inside one, or with a selection that already holds one, it adds a new
			 * block after instead.
			 */
			setNpcSpeaker: (attributes: {
				npcId: number;
				variant?: NpcSpeakerVariantKey;
			}) => ReturnType;
		};
	}
}

// What the editable node view needs from the surrounding Editor: the library its
// NPCs come from (null when the editor can't pick any) and, for editing an old
// post, its own `content_npcs` to fall back on for NPCs the library no longer lists.
export type NpcSpeakerContextValue = {
	library: NpcLibrary | null;
	fallback: readonly ContentNpc[];
};

export const NpcSpeakerContext = createContext<NpcSpeakerContextValue>({
	library: null,
	fallback: [],
});

// Mixed looks in one post are jarring, so the toggle switches every speech block.
function setAllVariants(
	editor: NodeViewProps["editor"],
	variant: NpcSpeakerVariantKey,
) {
	const { tr } = editor.state;
	editor.state.doc.descendants((node, pos) => {
		if (node.type.name === SPEAKER_NODE_NAME && node.attrs["variant"] !== variant) {
			tr.setNodeMarkup(pos, undefined, { ...node.attrs, variant });
		}
	});
	if (tr.docChanged) editor.view.dispatch(tr);
}

function NpcSpeakerView({ node, updateAttributes, deleteNode, editor }: NodeViewProps) {
	const { library, fallback } = useContext(NpcSpeakerContext);
	const [isChoosing, setIsChoosing] = useState(false);
	const nameRef = useRef<HTMLButtonElement>(null);
	const { data: listed = [] } = useQuery({
		...npcsQueryOptions(library ?? { kind: "me" }),
		enabled: library !== null,
	});
	const npcId: unknown = node.attrs.npcId;
	const speaker: SpeakerDisplay = findSpeaker(npcId, listed, fallback);
	const canChange = editor.isEditable && library !== null;
	const variant: NpcSpeakerVariantKey = isNpcSpeakerVariantKey(node.attrs.variant)
		? node.attrs.variant
		: "block";
	const isBubble = variant === "bubble";

	return (
		<NodeViewWrapper
			className="npc-speaker"
			data-type="npcSpeaker"
			data-variant={variant}
		>
			<div className="npc-speaker-avatar" contentEditable={false}>
				{speaker.image ? (
					<img src={speaker.image.url} alt="" />
				) : (
					<span>{initialOf(speaker.name)}</span>
				)}
			</div>
			<div className="npc-speaker-bubble">
				<div className="npc-speaker-name" contentEditable={false}>
					{canChange ? (
						// A plain button, as in the note node: the node view lives inside
						// ProseMirror, which is wary of pointer events it didn't expect.
						<button
							ref={nameRef}
							type="button"
							className="npc-speaker-name-button"
							aria-label={`Speaker: ${speaker.name}. Change`}
							aria-haspopup="dialog"
							onClick={() => setIsChoosing(true)}
						>
							{speaker.name}
						</button>
					) : (
						<span>{speaker.name}</span>
					)}
					{editor.isEditable && (
						<div className="npc-speaker-controls" contentEditable={false}>
							<button
								type="button"
								className="npc-speaker-toggle"
								aria-label={isBubble ? "Show as block" : "Show as speech bubble"}
								aria-pressed={isBubble}
								onClick={() => setAllVariants(editor, isBubble ? "block" : "bubble")}
							>
								{isBubble ? "Block" : "Bubble"}
							</button>
							<button
								type="button"
								className="npc-speaker-delete"
								aria-label="Delete speech block"
								onClick={deleteNode}
							>
								&times;
							</button>
						</div>
					)}
				</div>
				<NodeViewContent className="npc-speaker-content" />
			</div>
			{canChange && library !== null && (
				<NpcChooser
					library={library}
					isOpen={isChoosing}
					onOpenChange={setIsChoosing}
					triggerRef={nameRef}
					onChoose={(npc) => updateAttributes({ npcId: npc.id })}
				/>
			)}
		</NodeViewWrapper>
	);
}

const SPEAKER_NODE_NAME = "npcSpeaker";
// Matched by name: the roster extension imports this file, so importing it back
// would be circular.
const ROSTER_NODE_NAME = "npcRoster";
const nestedSpeakerKey = new PluginKey("npcSpeakerNoNesting");

// Rebuilds `node` with its children replaced, keeping it valid when they end up empty.
function withChildren(node: ProseMirrorNode, children: ProseMirrorNode[]) {
	return node.type.createAndFill(node.attrs, children, node.marks) ?? node;
}

// Below the first level of a speech block: a speech block in there is unwrapped to
// its content and a roster is pulled out into `rosters`.
function cleanDeep(
	node: ProseMirrorNode,
	rosters: ProseMirrorNode[],
): ProseMirrorNode[] {
	if (node.type.name === SPEAKER_NODE_NAME) {
		return node.children.flatMap((child) => cleanDeep(child, rosters));
	}
	if (node.type.name === ROSTER_NODE_NAME) {
		rosters.push(node);
		return [];
	}
	if (node.isLeaf) return [node];
	const children = node.children.flatMap((child) => cleanDeep(child, rosters));
	return [withChildren(node, children)];
}

// What replaces an outermost speech block so none nests: a directly nested block
// splits it (outer with the content before, the inner block, outer with the content
// after, empty halves dropped), a deeper one is unwrapped, and rosters follow it. The
// result is the block itself when there is nothing to repair. A split-off inner block
// is left as it is; if it nests again, the next pass handles it.
function repairSpeaker(outer: ProseMirrorNode): ProseMirrorNode[] {
	const parts: ProseMirrorNode[] = [];
	const rosters: ProseMirrorNode[] = [];
	let run: ProseMirrorNode[] = [];
	const flush = () => {
		if (run.length > 0) parts.push(outer.copy(Fragment.from(run)));
		run = [];
	};
	for (const child of outer.children) {
		if (child.type.name === SPEAKER_NODE_NAME) {
			flush();
			parts.push(child);
		} else {
			run.push(...cleanDeep(child, rosters));
		}
	}
	flush();
	return [...parts, ...rosters];
}

// A container block holding speech by one quick NPC, shown as its own bubble with
// the NPC's avatar beside it, so a post can hold a dialogue. Only the NPC's id is
// stored: its name and image are looked up when the post is shown, so renaming or
// re-imaging an NPC changes its old posts too (and a deleted one still renders).
export const NpcSpeaker = Node.create<NpcSpeakerOptions>({
	name: "npcSpeaker",
	group: "block",
	content: "block+",
	defining: true,
	isolating: true,

	addOptions() {
		return {
			HTMLAttributes: {},
			npcs: {},
		};
	},

	addAttributes() {
		return {
			npcId: {
				default: null,
				parseHTML: (element) => {
					const id = Number(element.getAttribute("data-npc-id"));
					return Number.isInteger(id) && id > 0 ? id : null;
				},
				renderHTML: (attributes) =>
					typeof attributes.npcId === "number"
						? { "data-npc-id": String(attributes.npcId) }
						: {},
			},
			variant: {
				default: "block",
				parseHTML: (element: HTMLElement) => {
					const variant = element.getAttribute("data-variant");
					return isNpcSpeakerVariantKey(variant) ? variant : "block";
				},
				renderHTML: (attributes: Record<string, unknown>) =>
					isNpcSpeakerVariantKey(attributes["variant"])
						? { "data-variant": attributes["variant"] }
						: {},
			},
		};
	},

	parseHTML() {
		return [
			{
				tag: `div[data-type="${this.name}"]`,
				// The avatar and name aren't document content.
				contentElement: ".npc-speaker-content",
			},
		];
	},

	renderHTML({ node, HTMLAttributes }) {
		const speaker = speakerFor(node.attrs.npcId, this.options.npcs);

		return [
			"div",
			mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
				"data-type": this.name,
				class: "npc-speaker",
			}),
			[
				"div",
				{ class: "npc-speaker-avatar" },
				speaker.image
					? ["img", { src: speaker.image.url, alt: "" }]
					: ["span", initialOf(speaker.name)],
			],
			[
				"div",
				{ class: "npc-speaker-bubble" },
				["div", { class: "npc-speaker-name" }, ["span", speaker.name]],
				["div", { class: "npc-speaker-content" }, 0],
			],
		];
	},

	addNodeView() {
		return ReactNodeViewRenderer(NpcSpeakerView);
	},

	addCommands() {
		const insertAfter = (
			{ state, tr, dispatch }: Pick<CommandProps, "state" | "tr" | "dispatch">,
			pos: number,
			attributes: { npcId: number; variant?: NpcSpeakerVariantKey },
		) => {
			if (dispatch) {
				const { schema } = state;
				const block = schema.nodes[this.name]?.create(
					attributes,
					schema.nodes["paragraph"]?.create(),
				);
				if (!block) return false;
				tr.insert(pos, block);
				// Inside the block, then inside its paragraph.
				tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView();
			}
			return true;
		};

		return {
			setNpcSpeaker: (attributes) => (props) => {
				const { state, commands } = props;
				const { selection } = state;
				const found = closestNode(state, this.name);
				if (found) {
					return insertAfter(props, found.pos + found.node.nodeSize, {
						variant: found.node.attrs["variant"],
						...attributes,
					});
				}
				if (selection.empty) {
					return commands.insertContent({
						type: this.name,
						attrs: attributes,
						content: [{ type: "paragraph" }],
					});
				}
				let containsSpeaker = false;
				state.doc.nodesBetween(selection.from, selection.to, (node) => {
					if (node.type.name === this.name) containsSpeaker = true;
					return !containsSpeaker;
				});
				if (containsSpeaker) {
					const { $to } = selection;
					return insertAfter(
						props,
						$to.depth === 0 ? $to.pos : $to.after(1),
						attributes,
					);
				}
				return commands.wrapIn(this.name, attributes);
			},
		};
	},

	addProseMirrorPlugins() {
		return [
			new Plugin({
				key: nestedSpeakerKey,
				appendTransaction: (transactions, _oldState, newState) => {
					if (!transactions.some((transaction) => transaction.docChanged)) return null;
					const outermost: { pos: number; node: ProseMirrorNode }[] = [];
					newState.doc.descendants((node, pos) => {
						if (node.type.name !== SPEAKER_NODE_NAME) return true;
						outermost.push({ pos, node });
						return false;
					});
					const tr = newState.tr;
					// Back to front, so a replacement doesn't shift the positions still to do.
					for (const { pos, node } of outermost.reverse()) {
						const parts = repairSpeaker(node);
						if (parts.length === 1 && parts[0]?.eq(node)) continue;
						tr.replaceWith(pos, pos + node.nodeSize, parts);
					}
					return tr.docChanged ? tr : null;
				},
			}),
		];
	},
});

export default NpcSpeaker;
