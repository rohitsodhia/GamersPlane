import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRouteWithContext,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "#/lib/api";
import {
	createCharacter,
	deleteCharacter,
	myCharactersQueryOptions,
	toggleCharacterLibrary,
} from "#/queries/character";
import { meQueryOptions } from "#/queries/me";
import {
	mySheetTemplateSystemsQueryOptions,
	mySheetTemplatesQueryOptions,
} from "#/queries/sheetTemplate";
import { systemsQueryOptions } from "#/queries/systems";
import { useAuthStore } from "#/stores/auth";
import { Route } from "./index";

vi.mock("#/queries/character", async (importOriginal) => ({
	...(await importOriginal<typeof import("#/queries/character")>()),
	createCharacter: vi.fn(),
	deleteCharacter: vi.fn(),
	toggleCharacterLibrary: vi.fn(),
}));

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("scrollTo", () => {});
	const payload = btoa(JSON.stringify({ exp: Date.now() / 1000 + 3600 }));
	useAuthStore.getState().setToken(`header.${payload}.signature`);
});
afterEach(() => {
	useAuthStore.getState().setToken(null);
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

async function setup() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
	});
	queryClient.setQueryData(meQueryOptions.queryKey, { id: 1 } as never);
	queryClient.setQueryData(systemsQueryOptions({ basic: true }).queryKey, [
		{ id: "dnd5", name: "D&D" },
	]);
	queryClient.setQueryData(mySheetTemplateSystemsQueryOptions.queryKey, [
		{ id: "dnd5", name: "D&D", has_logo: false },
	]);
	queryClient.setQueryData(mySheetTemplatesQueryOptions("dnd5").queryKey, [
		{ id: 3, name: "Basic sheet", creator: { id: 1 }, favorited: false },
	] as never);
	queryClient.setQueryData(myCharactersQueryOptions({ page: 1 }).queryKey, {
		characters: [
			{
				id: 7,
				label: "Aria",
				type: "pc",
				user: { id: 1 },
				sheet_template: { system: { name: "D&D" } },
				in_library: false,
				favorited: false,
			},
		],
		total: 1,
	} as never);

	const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()();
	const path = "/characters/";
	const pageRoute = Route.update({
		id: path,
		path,
		getParentRoute: () => rootRoute,
	} as never);
	rootRoute.addChildren([pageRoute] as never);
	// The tree is assembled here, so the app's registered route types don't apply.
	const router = createRouter({
		routeTree: rootRoute,
		history: createMemoryHistory({ initialEntries: [path] }),
		context: { queryClient },
	} as never);
	const { container } = render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router as never} />
		</QueryClientProvider>,
	);
	await screen.findByRole("link", { name: "Aria" });
	return { user: userEvent.setup(), container };
}

it("shows why a delete failed until the next list action", async () => {
	vi.mocked(deleteCharacter).mockRejectedValue(
		new ApiError(403, [{ code: "forbidden", detail: "Not yours to delete." }]),
	);
	const { user } = await setup();

	await user.click(screen.getByRole("button", { name: "Delete Character" }));
	await user.click(await screen.findByRole("button", { name: "Confirm" }));

	expect(await screen.findByRole("alert")).toHaveTextContent("Not yours to delete.");

	await user.click(screen.getByRole("button", { name: "Add to Library" }));

	await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
	expect(toggleCharacterLibrary).toHaveBeenCalled();
});

it("says something went wrong when creating fails without an API response", async () => {
	vi.mocked(createCharacter).mockRejectedValue(new TypeError("Failed to fetch"));
	const { user, container } = await setup();

	await user.type(screen.getByRole("textbox", { name: "Label" }), "Borin");
	// The list's system filter has the same placeholder.
	await user.type(container.querySelector("#character-system") as Element, "D&D");
	await user.click(await screen.findByRole("option", { name: "D&D" }));
	await user.click(await screen.findByRole("option", { name: "Basic sheet" }));
	await user.click(screen.getByRole("button", { name: "Create" }));

	expect(await screen.findByRole("alert")).toHaveTextContent(
		"Something went wrong. Please try again.",
	);
});
