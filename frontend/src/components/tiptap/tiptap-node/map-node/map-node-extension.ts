import { mergeAttributes, Node } from "@tiptap/core";
import { isMapSrc, normalizePins, normalizeZoom, readMapElement } from "./map";

export const MAP_NODE_NAME = "map";

declare module "@tiptap/core" {
	interface Commands<ReturnType> {
		map: {
			/** Insert a map. Returns false (and inserts nothing) when `src` isn't an http(s) URL. */
			insertMap: (options: {
				src: string;
				zoom?: number | null;
				pins?: unknown;
			}) => ReturnType;
		};
	}
}

// A map: an atom block holding an image URL, an optional starting zoom, and pins.
// The static HTML is a text link plus a list of pins, which doubles as the no-JS
// fallback and as the data the viewer is hydrated from. Parsing re-validates
// everything, and a node with a bad `src` is not created.
export const MapNode = Node.create({
	name: MAP_NODE_NAME,
	group: "block",
	atom: true,
	selectable: true,
	draggable: true,

	addAttributes() {
		return {
			src: {
				default: "",
				parseHTML: (element: HTMLElement) => readMapElement(element)?.src ?? "",
				renderHTML: () => ({}),
			},
			zoom: {
				default: null,
				parseHTML: (element: HTMLElement) => readMapElement(element)?.zoom ?? null,
				renderHTML: () => ({}),
			},
			pins: {
				default: [],
				parseHTML: (element: HTMLElement) => readMapElement(element)?.pins ?? [],
				renderHTML: () => ({}),
			},
		};
	},

	parseHTML() {
		return [
			{
				tag: `div[data-type="${MAP_NODE_NAME}"]`,
				getAttrs: (element) => (readMapElement(element as HTMLElement) ? null : false),
			},
		];
	},

	renderHTML({ node, HTMLAttributes }) {
		const src: unknown = node.attrs["src"];
		if (!isMapSrc(src)) {
			return ["div", mergeAttributes(HTMLAttributes, { "data-type": MAP_NODE_NAME })];
		}
		const zoom = normalizeZoom(node.attrs["zoom"]);
		const pins = normalizePins(node.attrs["pins"]);
		return [
			"div",
			mergeAttributes(HTMLAttributes, {
				"data-type": MAP_NODE_NAME,
				"data-src": src.trim(),
				...(zoom === null ? {} : { "data-zoom": String(zoom) }),
				class: "map-embed",
			}),
			["a", { href: src.trim(), rel: "noopener noreferrer" }, "Map image"],
			[
				"ul",
				{},
				...pins.map((pin) => [
					"li",
					{
						"data-x": String(pin.x),
						"data-y": String(pin.y),
						"data-color": pin.color,
					},
					pin.label,
				]),
			],
		];
	},

	addCommands() {
		return {
			insertMap:
				({ src, zoom, pins }) =>
				({ commands }) => {
					if (!isMapSrc(src)) return false;
					return commands.insertContent({
						type: this.name,
						attrs: {
							src: src.trim(),
							zoom: normalizeZoom(zoom),
							pins: normalizePins(pins),
						},
					});
				},
		};
	},
});

export default MapNode;
