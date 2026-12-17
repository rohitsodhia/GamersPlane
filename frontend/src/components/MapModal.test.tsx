import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
	type ImageState,
	type MapAttrs,
	MapModal,
	PIN_LIMIT_MESSAGE,
	validateMap,
} from "#/components/MapModal";

// A low pin limit keeps the over-the-limit test from rendering 500 rows.
vi.mock("#/components/tiptap/tiptap-node/map-node/map", async (importOriginal) => ({
	...(await importOriginal<
		typeof import("#/components/tiptap/tiptap-node/map-node/map")
	>()),
	MAX_PINS: 3,
}));

// Stands in for the Leaflet viewer: each button fires one of its callbacks.
vi.mock("#/components/tiptap/tiptap-node/map-node/MapViewer", () => ({
	MapViewer: (props: {
		onPick?: (x: number, y: number) => void;
		onPinMove?: (index: number, x: number, y: number) => void;
		onImageLoad?: (size: { width: number; height: number }) => void;
		onImageError?: () => void;
	}) => (
		<div>
			<button
				type="button"
				onClick={() => props.onImageLoad?.({ width: 200, height: 100 })}
			>
				stub load
			</button>
			<button type="button" onClick={() => props.onImageError?.()}>
				stub fail
			</button>
			<button type="button" onClick={() => props.onPick?.(30, 40)}>
				stub pick
			</button>
			<button type="button" onClick={() => props.onPinMove?.(0, 7, 8)}>
				stub move
			</button>
		</div>
	),
}));

const SRC = "https://example.com/map.png";
const row = (over: Partial<{ x: string; y: string; label: string }> = {}) => ({
	x: "1",
	y: "1",
	label: "",
	color: "default" as const,
	...over,
});
const loaded: ImageState = { src: SRC, status: "ok", width: 200, height: 100 };

describe("validateMap", () => {
	it.each([
		["", loaded, "Enter an http or https image URL."],
		["javascript:alert(1)", loaded, "Enter an http or https image URL."],
		[
			SRC,
			{ src: SRC, status: "error" } as ImageState,
			"That image could not be loaded.",
		],
		[SRC, null, "The image hasn't loaded yet."],
		[
			SRC,
			{
				src: "https://other.test/a.png",
				status: "ok",
				width: 1,
				height: 1,
			} as ImageState,
			"The image hasn't loaded yet.",
		],
	])("reports the image problem for %j", (src, image, message) => {
		expect(validateMap(src, [], image).src).toBe(message);
	});

	it("accepts a loaded image", () => {
		expect(validateMap(` ${SRC} `, [], loaded).src).toBeUndefined();
	});

	it("checks coordinates against the loaded image's size", () => {
		const [errors] = validateMap(SRC, [row({ x: "201", y: "101" })], loaded).rows;
		expect(errors).toEqual({
			x: "Must be between 0 and 200.",
			y: "Must be between 0 and 100.",
		});
	});

	it("falls back to the global limit before the image has loaded", () => {
		expect(validateMap(SRC, [row({ x: "100000", y: "100001" })], null).rows[0]).toEqual(
			{
				y: "Must be between 0 and 100000.",
			},
		);
	});

	it.each(["", "  ", "abc", "-1"])("rejects the coordinate %j", (x) => {
		expect(validateMap(SRC, [row({ x })], loaded).rows[0]?.x).toBeDefined();
	});

	it("limits a label to 200 characters", () => {
		const rows = [row({ label: "a".repeat(200) }), row({ label: "a".repeat(201) })];
		const [ok, tooLong] = validateMap(SRC, rows, loaded).rows;
		expect(ok?.label).toBeUndefined();
		expect(tooLong?.label).toBe("Label must be 200 characters or fewer.");
	});
});

function setup(initial: MapAttrs = { src: "", zoom: null, pins: [] }) {
	const onSave = vi.fn();
	const onOpenChange = vi.fn();
	const user = userEvent.setup();
	render(
		<MapModal isOpen onOpenChange={onOpenChange} initial={initial} onSave={onSave} />,
	);
	return { user, onSave, onOpenChange };
}

const withSrc: MapAttrs = { src: SRC, zoom: null, pins: [] };

describe("MapModal", () => {
	it("shows a message under the URL field when it is left with a bad value", async () => {
		const { user } = setup();
		await user.type(
			screen.getByRole("textbox", { name: "Image URL" }),
			"javascript:alert(1)",
		);
		expect(screen.queryByRole("alert")).toBeNull();
		await user.tab();
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Enter an http or https image URL.",
		);
	});

	it("does not submit on Enter in the URL field, and shows its message", async () => {
		const { user, onSave } = setup();
		await user.type(screen.getByRole("textbox", { name: "Image URL" }), "nope{Enter}");
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Enter an http or https image URL.",
		);
		expect(onSave).not.toHaveBeenCalled();
	});

	it("shows the load failure the viewer reports", async () => {
		const { user, onSave } = setup(withSrc);
		await user.click(screen.getByRole("button", { name: "stub fail" }));
		await user.click(screen.getByRole("button", { name: "Save" }));
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"That image could not be loaded.",
		);
		expect(onSave).not.toHaveBeenCalled();
	});

	it("blocks Save until the image has loaded", async () => {
		const { user, onSave } = setup(withSrc);
		await user.click(screen.getByRole("button", { name: "Save" }));
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"The image hasn't loaded yet.",
		);
		expect(onSave).not.toHaveBeenCalled();
	});

	it("shows a pin's coordinate and label messages after submit", async () => {
		const { user, onSave } = setup({
			...withSrc,
			pins: [{ x: 500, y: 5, label: "a".repeat(201), color: "red" }],
		});
		await user.click(screen.getByRole("button", { name: "stub load" }));
		await user.click(screen.getByRole("button", { name: "Save" }));
		const alerts = (await screen.findAllByRole("alert")).map(
			(alert) => alert.textContent,
		);
		expect(alerts).toEqual([
			"Pin 1 x: Must be between 0 and 200.",
			"Pin 1 label: Label must be 200 characters or fewer.",
		]);
		expect(onSave).not.toHaveBeenCalled();
	});

	it("adds a pin row when the viewer is clicked and focuses its label", async () => {
		const { user } = setup(withSrc);
		await user.click(screen.getByRole("button", { name: "stub pick" }));
		expect(screen.getByRole("textbox", { name: "Pin 1 x" })).toHaveValue("30");
		expect(screen.getByRole("textbox", { name: "Pin 1 y" })).toHaveValue("40");
		expect(screen.getByRole("textbox", { name: "Pin 1 label" })).toHaveFocus();
	});

	it("moves a pin's row when the viewer reports a drag", async () => {
		const { user } = setup({
			...withSrc,
			pins: [{ x: 1, y: 2, label: "A", color: "default" }],
		});
		await user.click(screen.getByRole("button", { name: "stub move" }));
		expect(screen.getByRole("textbox", { name: "Pin 1 x" })).toHaveValue("7");
		expect(screen.getByRole("textbox", { name: "Pin 1 y" })).toHaveValue("8");
	});

	it("adds and deletes rows", async () => {
		const { user } = setup({
			...withSrc,
			pins: [
				{ x: 1, y: 1, label: "A", color: "default" },
				{ x: 2, y: 2, label: "B", color: "default" },
			],
		});
		await user.click(screen.getByRole("button", { name: "Add pin" }));
		expect(screen.getAllByRole("textbox", { name: /^Pin \d label$/ })).toHaveLength(3);
		await user.click(screen.getByRole("button", { name: "Delete pin 1" }));
		const labels = screen.getAllByRole("textbox", { name: /^Pin \d label$/ });
		expect(labels.map((input) => (input as HTMLInputElement).value)).toEqual(["B", ""]);
	});

	it("refuses a 501st pin", async () => {
		const pins = Array.from({ length: 3 }, () => ({
			x: 1,
			y: 1,
			label: "",
			color: "default" as const,
		}));
		const { user } = setup({ ...withSrc, pins });
		await user.click(screen.getByRole("button", { name: "Add pin" }));
		expect(await screen.findByText(PIN_LIMIT_MESSAGE)).toHaveAttribute("role", "alert");
		expect(screen.getAllByRole("textbox", { name: /^Pin \d+ x$/ })).toHaveLength(3);
	});

	it("closes without saving when the area outside the dialog is clicked", async () => {
		const { user, onSave, onOpenChange } = setup({
			...withSrc,
			pins: [{ x: 10, y: 20, label: "Tavern", color: "red" }],
		});
		await user.click(document.body);
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(onSave).not.toHaveBeenCalled();
	});

	it("saves the rows as attrs", async () => {
		const { user, onSave } = setup({
			src: ` ${SRC} `,
			zoom: -2,
			pins: [{ x: 10, y: 20, label: "Tavern", color: "red" }],
		});
		await user.click(screen.getByRole("button", { name: "stub load" }));
		await user.click(screen.getByRole("button", { name: "stub pick" }));
		await user.type(screen.getByRole("textbox", { name: "Pin 2 label" }), "  Docks ");
		await user.click(screen.getByRole("button", { name: "Save" }));
		expect(onSave).toHaveBeenCalledWith({
			src: SRC,
			zoom: -2,
			pins: [
				{ x: 10, y: 20, label: "Tavern", color: "red" },
				{ x: 30, y: 40, label: "Docks", color: "default" },
			],
		});
	});
});
