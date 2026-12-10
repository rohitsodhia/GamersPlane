import { Editor, type JSONContent } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";
import { Box } from "../box-node/box-node-extension";
import { NpcRoster } from "../npc-roster-node/npc-roster-node-extension";
import { NpcSpeaker, setAllVariants } from "./npc-speaker-node-extension";

// The React node views need a query client the headless editor doesn't have.
const extensions = [
	StarterKit,
	Box,
	NpcSpeaker.extend({ addNodeView: undefined }),
	NpcRoster.extend({ addNodeView: undefined }),
];

const p = (text: string): JSONContent => ({
	type: "paragraph",
	content: [{ type: "text", text }],
});
const speaker = (npcId: number, ...content: JSONContent[]): JSONContent => ({
	type: "npcSpeaker",
	attrs: { npcId },
	content,
});
const roster = (): JSONContent => ({
	type: "npcRoster",
	attrs: { title: "", npcIds: [1] },
});

const makeEditor = (...content: JSONContent[]) =>
	new Editor({ extensions, content: { type: "doc", content } });

// A compact outline: "npcSpeaker#1(paragraph,paragraph)", rosters and paragraphs bare.
function outline(node: JSONContent): string {
	const attrs = node.attrs?.["npcId"] ? `#${node.attrs["npcId"]}` : "";
	if (node.type === "text") return "";
	const inner = (node.content ?? []).map(outline).filter(Boolean).join(",");
	return node.content && node.type !== "paragraph"
		? `${node.type}${attrs}(${inner})`
		: `${node.type}${attrs}`;
}
const topLevel = (editor: Editor) =>
	(editor.getJSON().content ?? []).map(outline).filter((o) => o !== "paragraph");

describe("setNpcSpeaker", () => {
	it("adds a sibling after the block the cursor is in, with the cursor in its paragraph", () => {
		const editor = makeEditor(speaker(1, p("one"), p("two")), p("tail"));
		editor.commands.setTextSelection(3);
		expect(editor.commands.setNpcSpeaker({ npcId: 2 })).toBe(true);
		const doc = editor.getJSON().content ?? [];
		expect(doc.map((n) => n.type)).toEqual(["npcSpeaker", "npcSpeaker", "paragraph"]);
		expect(doc[1]?.attrs?.["npcId"]).toBe(2);
		expect(doc[1]?.content).toEqual([{ type: "paragraph" }]);
		const $from = editor.state.selection.$from;
		expect($from.node(1).attrs["npcId"]).toBe(2);
		expect($from.parent.type.name).toBe("paragraph");
		editor.destroy();
	});

	it("ignores a selection inside a block instead of wrapping it", () => {
		const editor = makeEditor(speaker(1, p("one"), p("two")));
		editor.commands.setTextSelection({ from: 2, to: 10 });
		editor.commands.setNpcSpeaker({ npcId: 2 });
		expect(topLevel(editor)).toEqual([
			"npcSpeaker#1(paragraph,paragraph)",
			"npcSpeaker#2(paragraph)",
		]);
		editor.destroy();
	});

	it("adds a new block after a selection that contains a block, not inside it", () => {
		const editor = makeEditor(p("a"), speaker(1, p("one")), p("b"), p("c"));
		// From inside "a" to inside "b": covers the whole speech block.
		editor.commands.setTextSelection({ from: 1, to: 12 });
		editor.commands.setNpcSpeaker({ npcId: 2 });
		const doc = editor.getJSON().content ?? [];
		expect(doc.map((n) => n.type)).toEqual([
			"paragraph",
			"npcSpeaker",
			"paragraph",
			"npcSpeaker",
			"paragraph",
		]);
		expect(doc[3]?.attrs?.["npcId"]).toBe(2);
		editor.destroy();
	});

	it("outside a block, inserts a block at an empty cursor", () => {
		const editor = makeEditor(p("one"), p("two"));
		editor.commands.setTextSelection(2);
		editor.commands.setNpcSpeaker({ npcId: 3 });
		const doc = editor.getJSON().content ?? [];
		expect(doc.filter((n) => n.type === "npcSpeaker")).toHaveLength(1);
		editor.destroy();
	});

	it("outside a block, wraps a selection", () => {
		const wrapped = makeEditor(p("one"), p("two"));
		wrapped.commands.selectAll();
		wrapped.commands.setNpcSpeaker({ npcId: 3 });
		const first = wrapped.getJSON().content?.[0];
		expect(first?.type).toBe("npcSpeaker");
		expect(first?.content?.map((n) => n.type)).toEqual(["paragraph", "paragraph"]);
		wrapped.destroy();
	});
});

describe("speaker variant", () => {
	const htmlOf = (editor: Editor) => editor.getHTML();
	const parse = (html: string) => {
		const editor = new Editor({ extensions, content: html });
		const first = editor.getJSON().content?.[0];
		editor.destroy();
		return first;
	};

	it("renders a default block with data-variant=block", () => {
		const editor = makeEditor(speaker(1, p("hi")));
		expect(htmlOf(editor)).toContain('data-variant="block"');
		editor.destroy();
	});

	it("round-trips bubble through HTML", () => {
		const editor = makeEditor({
			type: "npcSpeaker",
			attrs: { npcId: 1, variant: "bubble" },
			content: [p("hi")],
		});
		const html = htmlOf(editor);
		expect(html).toContain('data-variant="bubble"');
		expect(parse(html)?.attrs?.["variant"]).toBe("bubble");
		editor.destroy();
	});

	it("parses a missing or unknown data-variant as block", () => {
		const base = (extra: string) =>
			`<div data-type="npcSpeaker" data-npc-id="1"${extra}><div class="npc-speaker-content"><p>hi</p></div></div>`;
		expect(parse(base(""))?.attrs?.["variant"]).toBe("block");
		expect(parse(base(' data-variant="fancy"'))?.attrs?.["variant"]).toBe("block");
	});

	it("inserts the new block with the variant of the block the cursor is in", () => {
		const editor = makeEditor({
			type: "npcSpeaker",
			attrs: { npcId: 1, variant: "bubble" },
			content: [p("one")],
		});
		editor.commands.setTextSelection(3);
		editor.commands.setNpcSpeaker({ npcId: 2 });
		const doc = editor.getJSON().content ?? [];
		expect(doc[1]?.attrs?.["npcId"]).toBe(2);
		expect(doc[1]?.attrs?.["variant"]).toBe("bubble");
		editor.commands.setTextSelection(3);
		editor.commands.setNpcSpeaker({ npcId: 3, variant: "block" });
		expect(editor.getJSON().content?.[1]?.attrs?.["variant"]).toBe("block");
		editor.destroy();
	});
});

describe("setAllVariants", () => {
	const variantOf = (npcId: number, variant: string): JSONContent => ({
		type: "npcSpeaker",
		attrs: { npcId, variant },
		content: [p("hi")],
	});
	const variants = (editor: Editor) =>
		(editor.getJSON().content ?? [])
			.filter((n) => n.type === "npcSpeaker")
			.map((n) => n.attrs?.["variant"]);

	it("switches every block in one undo step and leaves matching ones alone", () => {
		const editor = makeEditor(variantOf(1, "block"), variantOf(2, "bubble"));
		const matching = editor.state.doc.child(1);
		let docChanges = 0;
		editor.on("transaction", ({ transaction }) => {
			if (transaction.docChanged) docChanges++;
		});

		setAllVariants(editor, "bubble");

		expect(variants(editor)).toEqual(["bubble", "bubble"]);
		expect(editor.state.doc.child(1)).toBe(matching);
		expect(docChanges).toBe(1);
		editor.commands.undo();
		expect(variants(editor)).toEqual(["block", "bubble"]);
		editor.destroy();
	});

	it("does nothing when every block already matches", () => {
		const editor = makeEditor(variantOf(1, "bubble"));
		const before = editor.state.doc;

		setAllVariants(editor, "bubble");

		expect(editor.state.doc).toBe(before);
		editor.destroy();
	});
});

describe("speech blocks never nest", () => {
	const insert = (editor: Editor, content: JSONContent) =>
		editor.commands.insertContentAt(editor.state.doc.content.size, content);

	it("repairs a block pasted at a cursor inside another block", () => {
		const editor = makeEditor(speaker(1, p("one")));
		editor.commands.setTextSelection(3);
		editor.commands.insertContent(speaker(2, p("inner")));
		const nested = (editor.getJSON().content ?? []).some((n) =>
			JSON.stringify(n.content ?? []).includes("npcSpeaker"),
		);
		expect(nested).toBe(false);
		expect(topLevel(editor)).toContain("npcSpeaker#2(paragraph)");
		editor.destroy();
	});

	it("splits a block pasted directly into another around it", () => {
		const editor = makeEditor(p("x"));
		insert(editor, speaker(1, p("before"), speaker(2, p("inner")), p("after")));
		expect(topLevel(editor)).toEqual([
			"npcSpeaker#1(paragraph)",
			"npcSpeaker#2(paragraph)",
			"npcSpeaker#1(paragraph)",
		]);
		editor.destroy();
	});

	it("drops the halves that would be empty", () => {
		const atStart = makeEditor(p("x"));
		insert(atStart, speaker(1, speaker(2, p("inner")), p("after")));
		expect(topLevel(atStart)).toEqual([
			"npcSpeaker#2(paragraph)",
			"npcSpeaker#1(paragraph)",
		]);
		atStart.destroy();

		const only = makeEditor(p("x"));
		insert(only, speaker(1, speaker(2, p("inner"))));
		expect(topLevel(only)).toEqual(["npcSpeaker#2(paragraph)"]);
		only.destroy();
	});

	it("unwraps a block nested through another container", () => {
		const editor = makeEditor(p("x"));
		insert(
			editor,
			speaker(1, { type: "box", content: [speaker(2, p("one"), p("two"))] }),
		);
		expect(topLevel(editor)).toEqual(["npcSpeaker#1(box(paragraph,paragraph))"]);
		editor.destroy();
	});

	it("moves a pasted roster out to just after the block", () => {
		const editor = makeEditor(p("x"));
		insert(editor, speaker(1, p("a"), roster(), p("b")));
		expect(topLevel(editor)).toEqual([
			"npcSpeaker#1(paragraph,paragraph)",
			"npcRoster",
		]);
		editor.destroy();
	});

	it("moves a roster nested through a container out to after the block", () => {
		const editor = makeEditor(p("x"));
		insert(editor, speaker(1, { type: "box", content: [p("a"), roster()] }));
		expect(topLevel(editor)).toEqual(["npcSpeaker#1(box(paragraph))", "npcRoster"]);
		editor.destroy();
	});
});

describe("insertNpcRoster", () => {
	it("inserts after the block the cursor is in", () => {
		const editor = makeEditor(speaker(1, p("one")), p("tail"));
		editor.commands.setTextSelection(3);
		expect(editor.commands.insertNpcRoster()).toBe(true);
		expect(topLevel(editor)).toEqual(["npcSpeaker#1(paragraph)", "npcRoster"]);
		editor.destroy();
	});

	it("inserts at the cursor outside a block", () => {
		const editor = makeEditor(p("one"));
		editor.commands.setTextSelection(2);
		expect(editor.commands.insertNpcRoster()).toBe(true);
		expect(topLevel(editor)).toContain("npcRoster");
		editor.destroy();
	});
});
