import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Editor } from "@tiptap/core";
import { EditorContent } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapButton } from "#/components/Editor";
import { MapNode } from "./map-node-extension";
import { MapNodeEditable } from "./map-node-view";

// The dialog is covered in MapModal.test.tsx; here its Save is a button that
// returns fixed attrs.
vi.mock("#/components/MapModal", () => ({
	MapModal: ({
		isOpen,
		initial,
		onSave,
	}: {
		isOpen: boolean;
		initial: { src: string; zoom: number | null; pins: unknown[] };
		onSave: (attrs: unknown) => void;
	}) =>
		isOpen ? (
			<div>
				<output>{JSON.stringify(initial)}</output>
				<button
					type="button"
					onClick={() =>
						onSave({
							src: "https://example.com/new.png",
							zoom: 3,
							pins: [{ x: 5, y: 6, label: "New", color: "green" }],
						})
					}
				>
					stub save
				</button>
			</div>
		) : null,
}));
vi.mock("#/components/tiptap/tiptap-node/map-node/MapViewer", () => ({
	MapViewer: () => <div data-testid="viewer" />,
}));

const SRC = "https://example.com/map.png";
const attrs = {
	src: SRC,
	zoom: null,
	pins: [{ x: 1, y: 2, label: "A", color: "red" }],
};

const editors: Editor[] = [];
afterEach(() => {
	for (const editor of editors.splice(0)) editor.destroy();
});

function makeEditor(extension: typeof MapNode, content: string | object): Editor {
	const editor = new Editor({
		extensions: [StarterKit, extension],
		content: content as never,
	});
	editors.push(editor);
	return editor;
}

const mapNodes = (editor: Editor) =>
	editor.getJSON().content?.filter((node) => node.type === "map");

describe("map node view", () => {
	it("applies the dialog's result with updateAttributes", async () => {
		const editor = makeEditor(MapNodeEditable, {
			type: "doc",
			content: [{ type: "map", attrs }],
		});
		const user = userEvent.setup();
		render(<EditorContent editor={editor} />);

		expect(await screen.findByTestId("viewer")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Edit map" }));
		expect(screen.getByRole("status")).toHaveTextContent(`"src":"${SRC}"`);
		await user.click(screen.getByRole("button", { name: "stub save" }));

		expect(mapNodes(editor)).toEqual([
			{
				type: "map",
				attrs: {
					src: "https://example.com/new.png",
					zoom: 3,
					pins: [{ x: 5, y: 6, label: "New", color: "green" }],
				},
			},
		]);
	});

	it("has no Edit button when the editor is read-only", async () => {
		const editor = makeEditor(MapNodeEditable, {
			type: "doc",
			content: [{ type: "map", attrs }],
		});
		editor.setEditable(false);
		render(<EditorContent editor={editor} />);
		expect(await screen.findByTestId("viewer")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Edit map" })).toBeNull();
	});
});

describe("Map toolbar button", () => {
	it("inserts the saved map at the cursor", async () => {
		const editor = makeEditor(MapNode, "<p>hello</p>");
		const user = userEvent.setup();
		render(<MapButton editor={editor} />);

		await user.click(screen.getByRole("button", { name: "Map" }));
		expect(screen.getByRole("status")).toHaveTextContent('"pins":[]');
		await user.click(screen.getByRole("button", { name: "stub save" }));

		expect(mapNodes(editor)).toEqual([
			{
				type: "map",
				attrs: {
					src: "https://example.com/new.png",
					zoom: 3,
					pins: [{ x: 5, y: 6, label: "New", color: "green" }],
				},
			},
		]);
		expect(editor.getJSON().content?.map((node) => node.type)).toContain("paragraph");
	});
});
