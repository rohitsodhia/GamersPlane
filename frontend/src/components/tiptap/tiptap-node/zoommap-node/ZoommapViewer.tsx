import type * as Leaflet from "leaflet";
import { useEffect, useRef, useState } from "react";
import styles from "./ZoommapViewer.module.css";
import { isZoommapSrc, type ZoommapPin } from "./zoommap";

const PIN_SVG =
	'<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 20 12 20s12-11 12-20C24 5.4 18.6 0 12 0z"/><circle cx="12" cy="12" r="4" fill="#fff" stroke="none"/></svg>';

type Status = "loading" | "ready" | "error";

export type ZoommapViewerProps = {
	src: string;
	zoom: number | null;
	pins: readonly ZoommapPin[];
	/** Editing: a click on the image reports the spot in image pixels from the top-left. */
	onPick?: (x: number, y: number) => void;
	/** Editing: makes pins draggable and reports where one was dropped. */
	onPinMove?: (index: number, x: number, y: number) => void;
};

const toPixel = (value: number, max: number) =>
	Math.round(Math.min(Math.max(value, 0), max));

export function ZoommapViewer({
	src,
	zoom,
	pins,
	onPick,
	onPinMove,
}: ZoommapViewerProps) {
	const mapElement = useRef<HTMLDivElement>(null);
	const [status, setStatus] = useState<Status>("loading");
	const [loaded, setLoaded] = useState<{
		L: typeof Leaflet;
		map: Leaflet.Map;
		width: number;
		height: number;
	} | null>(null);
	// Latest values for callbacks and the one-time start view, so a new pins array or
	// handler doesn't rebuild the map.
	const latest = useRef({ pins, onPick, onPinMove });
	useEffect(() => {
		latest.current = { pins, onPick, onPinMove };
	});

	const validSrc = isZoommapSrc(src);

	useEffect(() => {
		const element = mapElement.current;
		if (!element || !isZoommapSrc(src)) {
			setStatus("error");
			return;
		}
		setStatus("loading");
		setLoaded(null);
		let cancelled = false;
		let map: Leaflet.Map | null = null;

		const image = new Image();
		image.onerror = () => {
			if (!cancelled) setStatus("error");
		};
		image.onload = async () => {
			const { naturalWidth: width, naturalHeight: height } = image;
			if (!width || !height) {
				setStatus("error");
				return;
			}
			let L: typeof Leaflet;
			try {
				[L] = await Promise.all([
					import("leaflet"),
					import("leaflet/dist/leaflet.css"),
				]);
			} catch {
				if (!cancelled) setStatus("error");
				return;
			}
			if (cancelled) return;
			map = L.map(element, {
				crs: L.CRS.Simple,
				minZoom: -5,
				zoomSnap: 1,
				attributionControl: false,
				scrollWheelZoom: false,
			});
			const bounds: Leaflet.LatLngBoundsExpression = [
				[0, 0],
				[height, width],
			];
			L.imageOverlay(src.trim(), bounds).addTo(map);
			map.fitBounds(bounds);
			const first = latest.current.pins[0];
			if (first) {
				map.setView([height - first.y, first.x], zoom ?? -1);
			} else {
				map.setView([height / 2, width / 2], zoom ?? -2);
			}
			// Wheel zoom would otherwise trap the page's own scrolling.
			map.on("focus click", () => map?.scrollWheelZoom.enable());
			map.on("blur", () => map?.scrollWheelZoom.disable());
			map.on("click", (event: Leaflet.LeafletMouseEvent) => {
				const pick = latest.current.onPick;
				const { lat, lng } = event.latlng;
				if (!pick || lat < 0 || lat > height || lng < 0 || lng > width) return;
				pick(toPixel(lng, width), toPixel(height - lat, height));
			});
			setLoaded({ L, map, width, height });
			setStatus("ready");
		};
		image.src = src.trim();

		return () => {
			cancelled = true;
			image.onload = null;
			image.onerror = null;
			map?.remove();
		};
	}, [src, zoom]);

	const editable = onPinMove !== undefined;
	useEffect(() => {
		if (!loaded) return;
		const { L, map, width, height } = loaded;
		const layer = L.layerGroup().addTo(map);
		pins.forEach((pin, index) => {
			const marker = L.marker([height - pin.y, pin.x], {
				icon: L.divIcon({
					className: `${styles["pin"]} ${styles[`pin-${pin.color}`] ?? ""}`,
					html: PIN_SVG,
					iconSize: [24, 32],
					iconAnchor: [12, 32],
					popupAnchor: [0, -30],
				}),
				title: pin.label,
				alt: pin.label,
				draggable: editable,
			});
			if (pin.label) {
				const content = document.createElement("span");
				content.textContent = pin.label;
				marker.bindPopup(content);
			}
			if (editable) {
				marker.on("dragend", () => {
					const { lat, lng } = marker.getLatLng();
					latest.current.onPinMove?.(
						index,
						toPixel(lng, width),
						toPixel(height - lat, height),
					);
				});
			}
			marker.addTo(layer);
		});
		return () => {
			layer.remove();
		};
	}, [loaded, pins, editable]);

	return (
		<div className={styles["viewer"]}>
			<div
				ref={mapElement}
				className={status === "error" ? styles["hidden"] : styles["map"]}
			/>
			{status === "loading" && (
				<output className={styles["status"]}>Loading map...</output>
			)}
			{status === "error" && (
				<div className={styles["status"]} role="alert">
					<span>
						The map image could not be loaded.
						{validSrc && (
							<>
								{" "}
								<a href={src.trim()} target="_blank" rel="noopener noreferrer">
									Open the image
								</a>
							</>
						)}
					</span>
				</div>
			)}
		</div>
	);
}
