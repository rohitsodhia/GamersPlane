export const MAX_PINS = 500;
export const MAX_LABEL_LENGTH = 200;
export const MAX_COORDINATE = 100000;
export const MIN_ZOOM = -5;
export const MAX_ZOOM = 5;

export const PIN_COLORS = ["default", "red", "amber", "green"] as const;
export type PinColor = (typeof PIN_COLORS)[number];

export type ZoommapPin = {
	x: number;
	y: number;
	label: string;
	color: PinColor;
};

export function isZoommapSrc(value: unknown): value is string {
	if (typeof value !== "string") return false;
	try {
		const { protocol } = new URL(value.trim());
		return protocol === "http:" || protocol === "https:";
	} catch {
		return false;
	}
}

function isCoordinate(value: unknown): value is number {
	return (
		typeof value === "number" &&
		Number.isFinite(value) &&
		value >= 0 &&
		value <= MAX_COORDINATE
	);
}

// v1's names that aren't ours (blue, black, orange, gray) fall back to the default
// pin along with anything unknown.
export function normalizeColor(value: unknown): PinColor {
	return PIN_COLORS.find((color) => color === value) ?? "default";
}

/**
 * Pins in the shape the node stores. A pin whose coordinates are not finite numbers
 * in 0..100000 is dropped, labels are cut to 200 characters, and only the first 500
 * pins are kept: excess is trimmed, never an error.
 */
export function normalizePins(value: unknown): ZoommapPin[] {
	if (!Array.isArray(value)) return [];
	const pins: ZoommapPin[] = [];
	for (const raw of value) {
		if (pins.length >= MAX_PINS) break;
		if (typeof raw !== "object" || raw === null) continue;
		const { x, y, label, color } = raw as Record<string, unknown>;
		if (!isCoordinate(x) || !isCoordinate(y)) continue;
		pins.push({
			x,
			y,
			label: typeof label === "string" ? label.slice(0, MAX_LABEL_LENGTH) : "",
			color: normalizeColor(color),
		});
	}
	return pins;
}

export type ZoommapData = { src: string; zoom: number | null; pins: ZoommapPin[] };

function numberAttr(element: Element, name: string): number {
	const raw = element.getAttribute(name);
	return raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
}

/**
 * The map held by a `div[data-type="zoommap"]` (the node's static HTML), run through
 * the same normalizers as the stored attrs. Null when its `src` isn't an http(s) URL.
 */
export function readZoommapElement(element: Element): ZoommapData | null {
	const src = element.getAttribute("data-src");
	if (!isZoommapSrc(src)) return null;
	return {
		src: src.trim(),
		zoom: normalizeZoom(element.getAttribute("data-zoom")),
		pins: normalizePins(
			Array.from(element.querySelectorAll("li")).map((li) => ({
				x: numberAttr(li, "data-x"),
				y: numberAttr(li, "data-y"),
				label: li.textContent ?? "",
				color: li.getAttribute("data-color"),
			})),
		),
	};
}

/** An integer from -5 to 5, or null (the viewer picks v1's default start). */
export function normalizeZoom(value: unknown): number | null {
	const number =
		typeof value === "string" && value.trim() !== "" ? Number(value) : value;
	return typeof number === "number" &&
		Number.isInteger(number) &&
		number >= MIN_ZOOM &&
		number <= MAX_ZOOM
		? number
		: null;
}
