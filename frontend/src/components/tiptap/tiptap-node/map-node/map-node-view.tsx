import type { NodeViewProps } from "@tiptap/react";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { useState } from "react";
import { Button } from "react-aria-components";
import { MapModal } from "#/components/MapModal";
import { MapViewer } from "./MapViewer";
import { normalizePins, normalizeZoom } from "./map";
import { MAP_NODE_NAME, MapNode } from "./map-node-extension";

// Editing view: the live viewer, plus a button that opens the dialog. Reading uses
// the static HTML from `renderHTML`, which TiptapContent hydrates.
export function MapView({ node, updateAttributes, editor }: NodeViewProps) {
	const [isEditing, setIsEditing] = useState(false);
	const src = typeof node.attrs["src"] === "string" ? node.attrs["src"] : "";
	const zoom = normalizeZoom(node.attrs["zoom"]);
	const pins = normalizePins(node.attrs["pins"]);

	return (
		<NodeViewWrapper className="map-embed" data-type={MAP_NODE_NAME}>
			<div className="map-embed-frame" contentEditable={false}>
				<MapViewer src={src} zoom={zoom} pins={pins} />
				{editor.isEditable && (
					<>
						<Button
							className="skew-btn map-embed-edit"
							onPress={() => setIsEditing(true)}
						>
							Edit
						</Button>
						<MapModal
							isOpen={isEditing}
							onOpenChange={setIsEditing}
							initial={{ src, zoom, pins }}
							onSave={(attrs) => updateAttributes(attrs)}
						/>
					</>
				)}
			</div>
		</NodeViewWrapper>
	);
}

/** The map node with its editing view, for the editor. Read-only content uses `MapNode`. */
export const MapNodeEditable = MapNode.extend({
	addNodeView() {
		return ReactNodeViewRenderer(MapView);
	},
});
