import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRouteWithContext,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { JSONContent } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meQueryOptions } from "#/queries/me";
import {
	discardSheetTemplateDraft,
	publishSheetTemplate,
	type SheetTemplate,
	sheetTemplateQueryOptions,
	updateSheetTemplate,
} from "#/queries/sheetTemplate";
import type { SheetSchema } from "../-components/types";
import { Route } from "./index";

vi.mock("#/queries/sheetTemplate", async (importOriginal) => ({
	...(await importOriginal<typeof import("#/queries/sheetTemplate")>()),
	updateSheetTemplate: vi.fn(),
	publishSheetTemplate: vi.fn(),
	discardSheetTemplateDraft: vi.fn(),
}));

vi.mock("#/components/JsonEditor", () => ({
	default: ({
		value,
		onChange,
	}: {
		value: string;
		onChange: (value: string) => void;
	}) => (
		<textarea
			aria-label="Layout JSON"
			value={value}
			onChange={(e) => onChange(e.target.value)}
		/>
	),
}));

vi.mock("#/components/Editor", async (importOriginal) => ({
	...(await importOriginal<typeof import("#/components/Editor")>()),
	default: ({
		id,
		ariaLabelledBy,
		onChange,
	}: {
		id: string;
		ariaLabelledBy: string;
		onChange: (value: JSONContent) => void;
	}) => (
		<textarea
			id={id}
			aria-labelledby={ariaLabelledBy}
			onChange={(e) =>
				onChange({
					type: "doc",
					content: [
						{
							type: "paragraph",
							content: [{ type: "text", text: e.target.value }],
						},
					],
				})
			}
		/>
	),
}));

const layout = (text: string) =>
	({ schema_version: 1, elements: [{ type: "label", text }] }) as SheetSchema;

const TEMPLATE: SheetTemplate = {
	id: 2,
	creator: { id: 1, username: "Keleth" },
	forked_from_id: null,
	name: "Fighter",
	system: { id: "dnd5", name: "D&D", has_logo: false },
	description: null,
	version_id: 5,
	version_number: null,
	latest_version_number: 1,
	changelog: null,
	is_draft: true,
	layout: layout("Original"),
	status: "private",
	removed_fields: [],
};

// What the API answers to a save: the submitted document, with the name trimmed.
const saved = (
	data: Parameters<typeof updateSheetTemplate>[1],
	removed_fields: SheetTemplate["removed_fields"] = [],
): SheetTemplate => ({
	...TEMPLATE,
	...data,
	name: data.name.trim(),
	removed_fields,
});

const savesRemoving = (...ids: string[]) =>
	vi.mocked(updateSheetTemplate).mockImplementationOnce(async (_id, data) =>
		saved(
			data,
			ids.map((id) => ({ id, label: `field_${id}`, moved: false })),
		),
	);

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
	vi.stubGlobal("scrollTo", () => {});
	vi.mocked(updateSheetTemplate).mockImplementation(async (_id, data) => saved(data));
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

async function setup() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
	});
	queryClient.setQueryData(sheetTemplateQueryOptions(2).queryKey, TEMPLATE);
	queryClient.setQueryData(meQueryOptions.queryKey, {
		id: 1,
		permissions: [],
	} as never);

	const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()();
	const path = "/characters/sheet-templates/$templateId/";
	const pageRoute = Route.update({
		id: path,
		path,
		getParentRoute: () => rootRoute,
	} as never);
	const listRoute = createRoute({
		getParentRoute: () => rootRoute,
		path: "/characters/sheet-templates/",
		component: () => <span>template list</span>,
	});
	rootRoute.addChildren([pageRoute, listRoute] as never);
	// The tree is assembled here, so the app's registered route types don't apply.
	const router = createRouter({
		routeTree: rootRoute,
		history: createMemoryHistory({
			initialEntries: ["/characters/sheet-templates/2"],
		}),
		context: { queryClient },
	} as never);
	const view = render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router as never} />
		</QueryClientProvider>,
	);
	await screen.findByRole("textbox", { name: "Name" });
	return { ...view, queryClient, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string) => screen.getByRole("button", { name });
const nameInput = () => screen.getByRole("textbox", { name: "Name" });

const writeCode = async (user: User, text: string) => {
	await user.click(button("Code"));
	const code = await screen.findByRole("textbox", { name: "Layout JSON" });
	await user.clear(code);
	await user.click(code);
	await user.paste(text);
};

const save = async (user: User) => {
	await user.click(button("Save"));
	await waitFor(() => expect(button("Save")).toBeEnabled());
};

const leave = (user: User) =>
	user.click(screen.getByRole("link", { name: "Back to templates" }));

const expectWarned = async () => {
	expect(await screen.findByRole("alertdialog")).toHaveTextContent("Unsaved changes");
};

const expectLeft = async () => {
	expect(await screen.findByText("template list")).toBeInTheDocument();
	expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
};

describe("unsaved changes", () => {
	it.each([
		["a name edit", (user: User) => user.type(nameInput(), "!")],
		[
			"a description edit",
			(user: User) =>
				user.type(screen.getByRole("textbox", { name: "Description" }), "a"),
		],
		[
			"a change log edit",
			(user: User) =>
				user.type(screen.getByRole("textbox", { name: "Change Log" }), "a"),
		],
		[
			"a layout edit",
			(user: User) => writeCode(user, JSON.stringify(layout("Edited"))),
		],
		["a layout that doesn't parse", (user: User) => writeCode(user, "{")],
	])("warns when leaving with %s", async (_what, edit) => {
		const { user } = await setup();

		await edit(user);
		await leave(user);

		await expectWarned();
	});

	it("doesn't warn when the layout is only reformatted", async () => {
		const { user } = await setup();

		await writeCode(user, JSON.stringify(TEMPLATE.layout));
		await leave(user);

		await expectLeft();
	});

	it("doesn't warn when a refetch changes what the inputs didn't adopt", async () => {
		const { user, queryClient } = await setup();

		act(() => {
			queryClient.setQueryData(sheetTemplateQueryOptions(2).queryKey, {
				...TEMPLATE,
				name: "Renamed elsewhere",
				layout: layout("Changed elsewhere"),
			});
		});
		await screen.findByRole("heading", { name: "Renamed elsewhere" });
		await leave(user);

		await expectLeft();
	});

	it("doesn't warn after a save, even one that trimmed the name", async () => {
		const { user } = await setup();

		await user.type(nameInput(), "  ");
		await user.type(screen.getByRole("textbox", { name: "Description" }), "a");
		await user.type(screen.getByRole("textbox", { name: "Change Log" }), "b");
		await writeCode(user, JSON.stringify(layout("Edited")));
		await save(user);

		expect(nameInput()).toHaveValue("Fighter");
		await leave(user);

		await expectLeft();
	});

	it.each([
		["a discarded layout edit", "", expectLeft],
		["a name edit a discard kept", "!", expectWarned],
	])("after a discard, accounts for %s", async (_what, typed, expected) => {
		vi.mocked(discardSheetTemplateDraft).mockResolvedValue({
			...TEMPLATE,
			is_draft: false,
			version_number: 1,
			layout: layout("Published"),
		});
		const { user } = await setup();
		if (typed) await user.type(nameInput(), typed);
		await writeCode(user, JSON.stringify(layout("Edited")));

		await user.click(button("Discard Draft"));
		await user.click(screen.getAllByRole("button", { name: "Confirm" })[0]);
		await screen.findAllByText("Draft discarded");
		await leave(user);

		await expected();
	});
});

describe("while saving", () => {
	it("locks the editors, including against the undo shortcut", async () => {
		let finish = () => {};
		vi.mocked(updateSheetTemplate).mockImplementation(
			(_id, data) =>
				new Promise((resolve) => {
					finish = () => resolve(saved(data));
				}),
		);
		const { user, container } = await setup();
		const block = () => container.querySelector('[data-sheet-node="elements.0"]');
		const inertAround = (el: Element | null) => el?.closest("[inert]") ?? null;
		await user.click(block() as Element);
		await user.keyboard("{Delete}");

		await user.click(button("Save"));
		(document.activeElement as HTMLElement).blur();
		await user.keyboard("{Control>}z{/Control}");

		expect(block()).toBeNull();
		expect(inertAround(nameInput())).not.toBeNull();
		expect(inertAround(button("+ Add element"))).not.toBeNull();
		expect(inertAround(button("Save"))).toBeNull();
		await user.click(button("Code"));
		expect(
			inertAround(await screen.findByRole("textbox", { name: "Layout JSON" })),
		).not.toBeNull();

		act(() => finish());
		await waitFor(() => expect(inertAround(nameInput())).toBeNull());
	});
});

describe("publish confirmation", () => {
	const confirmation = () => document.getElementById("publish-confirm") as HTMLElement;

	it("closes when a save drops nothing, keeping its list while it shuts", async () => {
		savesRemoving("a");
		savesRemoving();
		const { user } = await setup();

		await user.click(button("Publish"));
		await waitFor(() => expect(confirmation()).toHaveAttribute("data-open", "true"));
		await save(user);

		expect(confirmation()).toHaveAttribute("data-open", "false");
		expect(confirmation()).toHaveTextContent("remove this field: field_a.");
		expect(publishSheetTemplate).not.toHaveBeenCalled();
	});

	it("asks again, without publishing, if the confirming save drops more", async () => {
		savesRemoving("a");
		savesRemoving("a", "b");
		const { user } = await setup();

		await user.click(button("Publish"));
		await waitFor(() => expect(confirmation()).toHaveAttribute("data-open", "true"));
		await user.click(
			screen.getAllByRole("button", { name: "Confirm" }).at(-1) as Element,
		);

		await waitFor(() =>
			expect(confirmation()).toHaveTextContent(
				"remove these fields: field_a, field_b.",
			),
		);
		expect(confirmation()).toHaveAttribute("data-open", "true");
		expect(publishSheetTemplate).not.toHaveBeenCalled();
	});

	it("shows the latest list, and publishes on confirming that one", async () => {
		savesRemoving("a");
		savesRemoving("b", "c");
		savesRemoving("b", "c");
		vi.mocked(publishSheetTemplate).mockResolvedValue({
			...TEMPLATE,
			is_draft: false,
			version_number: 2,
			added_field_ids: [],
			removed_field_ids: ["b", "c"],
		});
		const { user } = await setup();

		await user.click(button("Publish"));
		await waitFor(() => expect(confirmation()).toHaveAttribute("data-open", "true"));
		await save(user);
		expect(confirmation()).toHaveTextContent("remove these fields: field_b, field_c.");

		await user.click(
			screen.getAllByRole("button", { name: "Confirm" }).at(-1) as Element,
		);

		await waitFor(() => expect(publishSheetTemplate).toHaveBeenCalledWith(2));
	});
});

it("says the name is required, and blocks saving, for a blank name", async () => {
	const { user } = await setup();

	await user.clear(nameInput());
	await user.type(nameInput(), "   ");

	expect(screen.getByRole("alert")).toHaveTextContent("Name is required.");
	expect(nameInput()).toHaveAccessibleDescription("Name is required.");
	expect(nameInput()).toBeInvalid();
	expect(button("Save")).toBeDisabled();
	expect(button("Publish")).toBeDisabled();
});
