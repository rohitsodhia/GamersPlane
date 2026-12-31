import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEBOUNCE_MS } from "#/lib/constants";
import { SheetRenderer } from "./SheetRenderer";
import { type LiveSave, SheetValuesProvider } from "./sheet-values";
import type { SheetSchema } from "./types";

const apiFetch = vi.fn();
vi.mock("#/lib/api", () => ({
	apiFetch: (path: string) => apiFetch(path),
}));

const answer = (terms: string[]) => async () => ({
	ok: true,
	json: async () => ({ terms }),
});

beforeEach(() => {
	apiFetch.mockReset();
	apiFetch.mockImplementation(answer(["Stealth", "Sterling Silver Tongue"]));
});

function renderSheet({
	field = {},
	mode = "edit",
	systemId = "dnd5e",
	design = false,
	value = "",
	onLiveSave,
	onSubmit,
}: {
	field?: object;
	mode?: "edit" | "display";
	systemId?: string | null;
	design?: boolean;
	value?: string;
	onLiveSave?: LiveSave;
	onSubmit?: () => void;
} = {}) {
	const queryClient = new QueryClient();
	const schema = {
		schema_version: 1,
		elements: [
			{ type: "input", id: "s1", name: "skill", autocomplete: "skills", ...field },
		],
	} as SheetSchema;
	render(
		<QueryClientProvider client={queryClient}>
			<SheetValuesProvider
				mode={mode}
				systemId={systemId ?? undefined}
				initialValues={{ s1: value }}
				onLiveSave={onLiveSave}
				canEditLive
			>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						onSubmit?.();
					}}
				>
					<SheetRenderer schema={schema} design={design} />
					<button type="submit">Save</button>
				</form>
			</SheetValuesProvider>
		</QueryClientProvider>,
	);
	return { input: screen.getByRole("textbox"), user: userEvent.setup() };
}

const pastDebounce = () =>
	act(() => new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS + 100)));

const option = (name: string) => screen.findByRole("menuitem", { name });

describe("an input with autocomplete", () => {
	it("asks only once the player has typed two characters", async () => {
		const { input, user } = renderSheet({ value: "Stealth" });

		await user.click(input);
		await pastDebounce();
		expect(apiFetch).not.toHaveBeenCalled();

		await user.clear(input);
		await user.type(input, "s ");
		await pastDebounce();
		expect(apiFetch).not.toHaveBeenCalled();

		await user.type(input, "t");
		await option("Stealth");
		expect(apiFetch).toHaveBeenCalledExactlyOnceWith(
			"/autocomplete/dnd5e/skills?search=s+t",
		);
	});

	it.each([
		["no system", { systemId: null }],
		["a whole number field", { field: { value_type: "int" } }],
		["the builder canvas", { design: true }],
	])("is a plain input with %s", async (_label, props) => {
		const { input, user } = renderSheet(props);

		await user.type(input, "12");
		await pastDebounce();

		expect(input).not.toHaveAttribute("aria-autocomplete");
		expect(apiFetch).not.toHaveBeenCalled();
	});

	it("picks with the mouse, saving only the term, once", async () => {
		const onLiveSave = vi.fn<LiveSave>().mockResolvedValue();
		const { input, user } = renderSheet({
			field: { live: true },
			mode: "display",
			onLiveSave,
		});

		await user.type(input, "Ste");
		await user.click(await option("Stealth"));

		expect(input).toHaveValue("Stealth");
		expect(input).toHaveFocus();
		expect(screen.queryByRole("menu")).toBeNull();
		await user.tab();
		expect(onLiveSave).toHaveBeenCalledExactlyOnceWith(["s1"], "Stealth");
	});

	it("picks with the keyboard without submitting the form", async () => {
		const onLiveSave = vi.fn<LiveSave>().mockResolvedValue();
		const onSubmit = vi.fn();
		const { input, user } = renderSheet({
			field: { live: true },
			mode: "display",
			onLiveSave,
			onSubmit,
		});

		await user.type(input, "Ste");
		await option("Stealth");
		await user.keyboard("{ArrowDown}{Enter}");

		expect(input).toHaveValue("Stealth");
		await user.tab();
		expect(onLiveSave).toHaveBeenCalledExactlyOnceWith(["s1"], "Stealth");
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it("leaves Enter to the plain field while nothing is highlighted", async () => {
		const onLiveSave = vi.fn<LiveSave>().mockResolvedValue();
		const onSubmit = vi.fn();
		const { input, user } = renderSheet({
			field: { live: true },
			mode: "display",
			onLiveSave,
			onSubmit,
		});

		await user.type(input, "Ste");
		await option("Stealth");
		await user.keyboard("{Enter}");

		expect(input).toHaveValue("Ste");
		expect(onLiveSave).toHaveBeenCalledExactlyOnceWith(["s1"], "Ste");
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("closes on Escape, keeping the text unsaved", async () => {
		const onLiveSave = vi.fn<LiveSave>().mockResolvedValue();
		const { input, user } = renderSheet({
			field: { live: true },
			mode: "display",
			onLiveSave,
		});

		await user.type(input, "Ste");
		await option("Stealth");
		await user.keyboard("{Escape}");

		expect(screen.queryByRole("menu")).toBeNull();
		expect(input).toHaveValue("Ste");
		expect(onLiveSave).not.toHaveBeenCalled();
	});

	it("saves the typed text on tabbing away from an open menu", async () => {
		const onLiveSave = vi.fn<LiveSave>().mockResolvedValue();
		const { input, user } = renderSheet({
			field: { live: true },
			mode: "display",
			onLiveSave,
		});

		await user.type(input, "Ste");
		await option("Stealth");
		await user.tab();

		expect(onLiveSave).toHaveBeenCalledExactlyOnceWith(["s1"], "Ste");
		expect(screen.queryByRole("menu")).toBeNull();
	});

	// Assistive technology can move real focus into the menu to pick.
	it("doesn't save the half-typed text when focus moves into the menu", async () => {
		const onLiveSave = vi.fn<LiveSave>().mockResolvedValue();
		const { input, user } = renderSheet({
			field: { live: true },
			mode: "display",
			onLiveSave,
		});

		await user.type(input, "Ste");
		fireEvent.blur(input, { relatedTarget: await option("Stealth") });

		expect(onLiveSave).not.toHaveBeenCalled();
		expect(screen.getByRole("menu")).toBeInTheDocument();
	});

	it("drops the last suggestions as soon as the text changes", async () => {
		const { input, user } = renderSheet();

		await user.type(input, "Ste");
		await option("Stealth");
		await user.type(input, "x");

		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("leaves out terms longer than the field takes", async () => {
		const { input, user } = renderSheet({ field: { maxlength: 10 } });

		await user.type(input, "Ste");

		await option("Stealth");
		expect(screen.getAllByRole("menuitem")).toHaveLength(1);
	});

	it.each([
		["the only term is what's typed", answer(["Stealth"])],
		[
			"the request fails",
			async () => ({
				ok: false,
				status: 500,
				json: async () => ({ terms: ["Stealthy"] }),
			}),
		],
	])("shows no menu when %s", async (_label, response) => {
		apiFetch.mockImplementation(response);
		const { input, user } = renderSheet();

		await user.type(input, "Stealth");
		await pastDebounce();

		expect(apiFetch).toHaveBeenCalled();
		expect(screen.queryByRole("menu")).toBeNull();
		expect(screen.queryByRole("alert")).toBeNull();
	});
});
