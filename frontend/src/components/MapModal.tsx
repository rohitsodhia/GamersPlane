import { useEffect, useRef, useState } from "react";
import {
	Button,
	Dialog,
	Heading,
	Input,
	Label,
	Modal,
	ModalOverlay,
	TextField,
} from "react-aria-components";
import { MapViewer } from "#/components/tiptap/tiptap-node/map-node/MapViewer";
import {
	isMapSrc,
	MAX_COORDINATE,
	MAX_LABEL_LENGTH,
	MAX_PINS,
	MAX_ZOOM,
	type MapPin,
	MIN_ZOOM,
	normalizeZoom,
	PIN_COLORS,
	type PinColor,
} from "#/components/tiptap/tiptap-node/map-node/map";
import styles from "./MapModal.module.css";
import { Select } from "./Select";

export type MapAttrs = { src: string; zoom: number | null; pins: MapPin[] };

type Row = { key: number; x: string; y: string; label: string; color: PinColor };
type RowErrors = { x?: string; y?: string; label?: string };
export type MapFormErrors = { src?: string; rows: RowErrors[] };
export type ImageState =
	| { src: string; status: "ok"; width: number; height: number }
	| { src: string; status: "error" }
	| null;

const AUTO_ZOOM = "auto";
const ZOOM_OPTIONS = [
	{ id: AUTO_ZOOM, label: "Auto" },
	...Array.from({ length: MAX_ZOOM - MIN_ZOOM + 1 }, (_, i) => ({
		id: String(MIN_ZOOM + i),
		label: String(MIN_ZOOM + i),
	})),
];
const COLOR_OPTIONS = PIN_COLORS.map((color) => ({
	id: color,
	label: color.charAt(0).toUpperCase() + color.slice(1),
}));

export const PIN_LIMIT_MESSAGE = `A map can have at most ${MAX_PINS} pins.`;

function coordinateError(raw: string, max: number): string | undefined {
	const text = raw.trim();
	const value = Number(text);
	if (text === "" || !Number.isFinite(value)) return "Enter a number.";
	if (value < 0 || value > max) return `Must be between 0 and ${max}.`;
	return undefined;
}

/**
 * Everything wrong with the form. `image` is the last load result; a result for a
 * different address than the field holds counts as not loaded, since coordinates
 * can't be checked against an image that isn't there.
 */
export function validateMap(
	src: string,
	rows: readonly Omit<Row, "key">[],
	image: ImageState,
): MapFormErrors {
	const trimmed = src.trim();
	const errors: MapFormErrors = { rows: [] };
	const current = image && image.src === trimmed ? image : null;
	if (!isMapSrc(trimmed)) {
		errors.src = "Enter an http or https image URL.";
	} else if (current?.status === "error") {
		errors.src = "That image could not be loaded.";
	} else if (!current) {
		errors.src = "The image hasn't loaded yet.";
	}
	const width = current?.status === "ok" ? current.width : MAX_COORDINATE;
	const height = current?.status === "ok" ? current.height : MAX_COORDINATE;
	errors.rows = rows.map((row) => {
		const rowErrors: RowErrors = {};
		const x = coordinateError(row.x, width);
		const y = coordinateError(row.y, height);
		if (x) rowErrors.x = x;
		if (y) rowErrors.y = y;
		if (row.label.trim().length > MAX_LABEL_LENGTH) {
			rowErrors.label = `Label must be ${MAX_LABEL_LENGTH} characters or fewer.`;
		}
		return rowErrors;
	});
	return errors;
}

const hasErrors = (errors: MapFormErrors) =>
	errors.src !== undefined || errors.rows.some((row) => row.x || row.y || row.label);

// Knows nothing of where it was opened from: `onSave` gets the new attrs and the
// modal closes.
export function MapModal({
	isOpen,
	onOpenChange,
	initial,
	onSave,
}: {
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	initial: MapAttrs;
	onSave: (attrs: MapAttrs) => void;
}) {
	return (
		<ModalOverlay
			className={styles["overlay"]}
			isOpen={isOpen}
			onOpenChange={onOpenChange}
			isDismissable
		>
			<Modal className={styles["modal"]}>
				<Dialog aria-label="Map" className={styles["dialog"]}>
					{({ close }) => (
						<MapForm
							initial={initial}
							onSave={(attrs) => {
								onSave(attrs);
								close();
							}}
							onCancel={close}
						/>
					)}
				</Dialog>
			</Modal>
		</ModalOverlay>
	);
}

let nextRowKey = 0;
const newRow = (
	x: string,
	y: string,
	label = "",
	color: PinColor = "default",
): Row => ({
	key: nextRowKey++,
	x,
	y,
	label,
	color,
});

// Mounted only while the modal is open, so each opening starts from `initial`.
function MapForm({
	initial,
	onSave,
	onCancel,
}: {
	initial: MapAttrs;
	onSave: (attrs: MapAttrs) => void;
	onCancel: () => void;
}) {
	const [src, setSrc] = useState(initial.src);
	// The address the viewer loads: it follows the field on blur or Enter, not on
	// every keystroke.
	const [previewSrc, setPreviewSrc] = useState(initial.src.trim());
	const [zoom, setZoom] = useState(
		initial.zoom === null ? AUTO_ZOOM : String(initial.zoom),
	);
	const [rows, setRows] = useState<Row[]>(() =>
		initial.pins.map((pin) =>
			newRow(String(pin.x), String(pin.y), pin.label, pin.color),
		),
	);
	const [image, setImage] = useState<ImageState>(null);
	const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
	const [submitted, setSubmitted] = useState(false);
	const [limitHit, setLimitHit] = useState(false);
	const [focusKey, setFocusKey] = useState<number | null>(null);
	const labelInputs = useRef(new Map<number, HTMLInputElement>());

	useEffect(() => {
		if (focusKey === null) return;
		labelInputs.current.get(focusKey)?.focus();
		setFocusKey(null);
	}, [focusKey]);

	const trimmedSrc = src.trim();
	const errors = validateMap(src, rows, image);
	const isShown = (id: string) => submitted || shown.has(id);
	const show = (id: string) => setShown((current) => new Set(current).add(id));

	const updateRow = (key: number, change: Partial<Row>) =>
		setRows((current) =>
			current.map((row) => (row.key === key ? { ...row, ...change } : row)),
		);

	const addRow = (x: string, y: string) => {
		if (rows.length >= MAX_PINS) {
			setLimitHit(true);
			return;
		}
		const row = newRow(x, y);
		setRows((current) => [...current, row]);
		setFocusKey(row.key);
	};

	// Pins the viewer can draw: the rows whose coordinates parse. The viewer reports
	// moves by index into this list.
	const drawn = rows.flatMap((row, rowIndex) => {
		const x = Number(row.x);
		const y = Number(row.y);
		return row.x.trim() !== "" &&
			row.y.trim() !== "" &&
			Number.isFinite(x) &&
			Number.isFinite(y) &&
			x >= 0 &&
			y >= 0 &&
			x <= MAX_COORDINATE &&
			y <= MAX_COORDINATE
			? [{ rowIndex, pin: { x, y, label: row.label, color: row.color } }]
			: [];
	});

	const submit = () => {
		setSubmitted(true);
		setPreviewSrc(trimmedSrc);
		if (hasErrors(errors)) return;
		onSave({
			src: trimmedSrc,
			zoom: normalizeZoom(zoom === AUTO_ZOOM ? null : Number(zoom)),
			pins: rows.map((row) => ({
				x: Number(row.x),
				y: Number(row.y),
				label: row.label.trim(),
				color: row.color,
			})),
		});
	};

	return (
		<form
			className={styles["form"]}
			noValidate
			onSubmit={(e) => {
				e.preventDefault();
				// React bubbles this through the portal to a surrounding form (the post
				// form), which would otherwise submit the post.
				e.stopPropagation();
				submit();
			}}
		>
			<Heading slot="title" className={styles["title"]}>
				Map
			</Heading>
			<TextField
				className={styles["field"]}
				name="map_image_url"
				value={src}
				onChange={setSrc}
				onBlur={() => {
					show("src");
					setPreviewSrc(trimmedSrc);
				}}
				autoFocus
			>
				<Label>Image URL</Label>
				<Input
					inputMode="url"
					autoComplete="off"
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							show("src");
							setPreviewSrc(trimmedSrc);
						}
					}}
				/>
			</TextField>
			{isShown("src") && errors.src && (
				<div className="error" role="alert">
					{errors.src}
				</div>
			)}
			<div className={styles["field"]}>
				<span id="map-zoom-label">Starting zoom</span>
				<Select
					id="map-zoom"
					name="map_zoom"
					items={ZOOM_OPTIONS}
					getId={(option) => option.id}
					getLabel={(option) => option.label}
					selectedId={zoom}
					onChange={setZoom}
					ariaLabelledBy="map-zoom-label"
				/>
			</div>
			{isMapSrc(previewSrc) ? (
				<MapViewer
					src={previewSrc}
					zoom={normalizeZoom(zoom === AUTO_ZOOM ? null : Number(zoom))}
					pins={drawn.map((entry) => entry.pin)}
					onPick={(x, y) => addRow(String(x), String(y))}
					onPinMove={(index, x, y) => {
						const entry = drawn[index];
						if (entry) {
							const row = rows[entry.rowIndex];
							if (row) updateRow(row.key, { x: String(x), y: String(y) });
						}
					}}
					onImageLoad={({ width, height }) =>
						setImage({ src: previewSrc, status: "ok", width, height })
					}
					onImageError={() => setImage({ src: previewSrc, status: "error" })}
				/>
			) : (
				<p className={styles["note"]}>
					Enter an image URL to see the map and place pins on it.
				</p>
			)}
			<p className={styles["note"]}>
				Click the map to add a pin, or drag a pin to move it.
			</p>
			<div className={styles["pins"]}>
				{rows.map((row, index) => {
					const rowErrors = errors.rows[index] ?? {};
					const label = `Pin ${index + 1}`;
					return (
						<div key={row.key} className={styles["pin-row"]}>
							<TextField
								className={styles["coordinate"]}
								name={`map_pin_x_${index}`}
								aria-label={`${label} x`}
								value={row.x}
								onChange={(x) => updateRow(row.key, { x })}
								onBlur={() => show(`x${row.key}`)}
							>
								<Input inputMode="numeric" autoComplete="off" />
							</TextField>
							<TextField
								className={styles["coordinate"]}
								name={`map_pin_y_${index}`}
								aria-label={`${label} y`}
								value={row.y}
								onChange={(y) => updateRow(row.key, { y })}
								onBlur={() => show(`y${row.key}`)}
							>
								<Input inputMode="numeric" autoComplete="off" />
							</TextField>
							<TextField
								className={styles["label"]}
								name={`map_pin_label_${index}`}
								aria-label={`${label} label`}
								value={row.label}
								onChange={(value) => updateRow(row.key, { label: value })}
								onBlur={() => show(`label${row.key}`)}
							>
								<Input
									autoComplete="off"
									ref={(element) => {
										if (element) labelInputs.current.set(row.key, element);
										else labelInputs.current.delete(row.key);
									}}
								/>
							</TextField>
							<Select
								id={`map-pin-color-${index}`}
								name={`map_pin_color_${index}`}
								items={COLOR_OPTIONS}
								getId={(option) => option.id}
								getLabel={(option) => option.label}
								selectedId={row.color}
								onChange={(color) => updateRow(row.key, { color: color as PinColor })}
								ariaLabel={`${label} color`}
							/>
							<Button
								className="skew-btn"
								aria-label={`Delete ${label.toLowerCase()}`}
								onPress={() =>
									setRows((current) => current.filter((r) => r.key !== row.key))
								}
							>
								Delete
							</Button>
							{(
								[
									["x", rowErrors.x],
									["y", rowErrors.y],
									["label", rowErrors.label],
								] as const
							).map(
								([field, message]) =>
									message &&
									isShown(`${field}${row.key}`) && (
										<div key={field} className="error" role="alert">
											{label} {field}: {message}
										</div>
									),
							)}
						</div>
					);
				})}
			</div>
			{limitHit && (
				<div className="error" role="alert">
					{PIN_LIMIT_MESSAGE}
				</div>
			)}
			<div className={styles["actions"]}>
				<Button className="skew-btn" onPress={() => addRow("0", "0")}>
					Add pin
				</Button>
				<span className={styles["spacer"]} />
				<Button type="submit" className="skew-btn">
					Save
				</Button>
				<Button className="skew-btn" onPress={onCancel}>
					Cancel
				</Button>
			</div>
		</form>
	);
}
