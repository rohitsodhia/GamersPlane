import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { completeDisplayValues } from "./display-values";
import { SheetRenderer } from "./SheetRenderer";
import {
	type LiveSave,
	type ScopeValues,
	type SheetStore,
	SheetValuesProvider,
	useSheetStore,
} from "./sheet-values";
import type { SheetSchema } from "./types";

const schema = (extra: object = {}) =>
	({
		schema_version: 1,
		elements: [{ type: "input", id: "hp1", name: "hp", value_type: "int", ...extra }],
	}) as SheetSchema;

function Probe({ onStore }: { onStore: (store: SheetStore) => void }) {
	onStore(useSheetStore());
	return null;
}

function setup({
	extra,
	values,
	onLiveSave,
}: {
	extra?: object;
	values?: ScopeValues;
	onLiveSave?: LiveSave;
} = {}) {
	let store: SheetStore | undefined;
	render(
		<SheetValuesProvider
			mode={onLiveSave ? "display" : "edit"}
			initialValues={values}
			onLiveSave={onLiveSave}
			canEditLive={onLiveSave != null}
		>
			<SheetRenderer schema={schema(extra)} />
			<Probe
				onStore={(next) => {
					store = next;
				}}
			/>
		</SheetValuesProvider>,
	);
	return {
		box: screen.getByRole<HTMLInputElement>("textbox"),
		stored: () => store?.snapshot()["hp1"],
		user: userEvent.setup(),
	};
}

describe("a whole number input", () => {
	it("saves a number, showing the tidied text once left", async () => {
		const { box, stored, user } = setup();

		await user.type(box, "+3");
		expect(stored()).toBe(3);
		expect(box).toHaveValue("+3");

		await user.tab();
		expect(box).toHaveValue("3");
	});

	it("asks for a number pad and blocks anything but digits", async () => {
		const { box, stored, user } = setup();

		await user.type(box, "-1a.2 ");

		expect(box).toHaveAttribute("inputmode", "numeric");
		expect(box).toHaveValue("12");
		expect(stored()).toBe(12);
	});

	it("takes a leading minus on the normal keyboard when negatives are allowed", async () => {
		const { box, stored, user } = setup({ extra: { allow_negative: true } });

		await user.type(box, "-");
		expect(box).toHaveValue("-");
		expect(stored()).toBeUndefined();

		await user.type(box, "4-");
		expect(box).not.toHaveAttribute("inputmode");
		expect(box).toHaveValue("-4");
		expect(stored()).toBe(-4);
	});

	it("keeps the stored number while only a sign is typed, restoring it on leaving", async () => {
		const { box, stored, user } = setup({ values: { hp1: 7 } });

		await user.tripleClick(box);
		await user.keyboard("+");
		expect(box).toHaveValue("+");
		expect(stored()).toBe(7);

		await user.tab();
		expect(box).toHaveValue("7");
	});

	it("empties to an empty string, like a text input", async () => {
		const { box, stored, user } = setup({ values: { hp1: 7 } });

		await user.clear(box);

		expect(stored()).toBe("");
		expect(box).toHaveValue("");
	});

	it("seeds a string default as a number", () => {
		const { box, stored } = setup({ extra: { default: "10" } });

		expect(box).toHaveValue("10");
		expect(stored()).toBe(10);
	});

	it("shows a legacy value, and lets it be cut down or have digits changed", async () => {
		const { box, stored, user } = setup({ values: { hp1: "12 (+1)" } });
		expect(box).toHaveValue("12 (+1)");

		await user.type(box, "x");
		expect(stored()).toBe("12 (+1)");

		await user.type(box, "3", { initialSelectionStart: 2, initialSelectionEnd: 2 });
		expect(stored()).toBe("123 (+1)");

		await user.type(box, "{Backspace>5}");
		expect(stored()).toBe(123);
	});

	it("saves a live edit as a number, and nothing for a lone sign", async () => {
		const onLiveSave = vi.fn().mockResolvedValue(undefined);
		const { box, user } = setup({
			extra: { live: true, allow_negative: true },
			values: { hp1: 7 },
			onLiveSave,
		});

		await user.tripleClick(box);
		await user.keyboard("-");
		await user.tab();
		expect(onLiveSave).not.toHaveBeenCalled();

		await user.tripleClick(box);
		await user.keyboard("-2{Enter}");
		await waitFor(() => expect(onLiveSave).toHaveBeenCalledWith(["hp1"], -2));
		expect(onLiveSave).toHaveBeenCalledTimes(1);
	});

	it("reads a string default as a number in display mode", () => {
		const completed = completeDisplayValues(schema({ default: "+5" }).elements, {});

		expect(completed["hp1"]).toBe(5);
	});
});

describe("a signed whole number input", () => {
	const signed = { format: "signed", allow_negative: true };

	it.each([
		[3, "+3"],
		["3", "+3"],
		[0, "+0"],
		[-2, "-2"],
		["12 (+1)", "12 (+1)"],
		["", ""],
	])("reads %j as %j", (stored, shown) => {
		const { container } = render(
			<SheetValuesProvider mode="display" initialValues={{ hp1: stored }}>
				<SheetRenderer schema={schema(signed)} />
			</SheetValuesProvider>,
		);

		expect(container.textContent).toBe(shown);
	});

	it.each([
		["a text input", { ...signed, value_type: "text" }],
		["an input without the format", {}],
	])("shows no sign on %s", (_, extra) => {
		const { container } = render(
			<SheetValuesProvider mode="display" initialValues={{ hp1: 3 }}>
				<SheetRenderer schema={schema(extra)} />
			</SheetValuesProvider>,
		);

		expect(container.textContent).toBe("3");
	});

	it("shows no sign in a live input", () => {
		const { box } = setup({
			extra: { ...signed, live: true },
			values: { hp1: 3 },
			onLiveSave: vi.fn(),
		});

		expect(box).toHaveValue("3");
	});
});
