import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRouteWithContext,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	createSheetTemplate,
	mySheetTemplatesListQueryOptions,
} from "#/queries/sheetTemplate";
import { systemsQueryOptions } from "#/queries/systems";
import { useAuthStore } from "#/stores/auth";
import { Route } from "./index";

vi.mock("#/queries/sheetTemplate", async (importOriginal) => ({
	...(await importOriginal<typeof import("#/queries/sheetTemplate")>()),
	createSheetTemplate: vi.fn(),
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
	queryClient.setQueryData(systemsQueryOptions({ basic: true }).queryKey, [
		{ id: "dnd5", name: "D&D" },
	]);
	queryClient.setQueryData(mySheetTemplatesListQueryOptions({ page: 1 }).queryKey, {
		sheet_templates: [],
		total: 0,
	} as never);

	const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()();
	const path = "/characters/sheet-templates/";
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
	render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router as never} />
		</QueryClientProvider>,
	);
	await screen.findByRole("textbox", { name: "Name" });
	return userEvent.setup();
}

const create = () => screen.getByRole("button", { name: "Create" });

it("shows both field errors on submitting an untouched form, and for a blank name", async () => {
	const user = await setup();

	await user.click(create());

	expect(await screen.findByText("Name is required.")).toBeInTheDocument();
	expect(screen.getByText("You must pick a system.")).toBeInTheDocument();

	await user.type(screen.getByRole("textbox", { name: "Name" }), "   ");
	await user.tab();

	expect(screen.getByText("Name is required.")).toBeInTheDocument();
	expect(createSheetTemplate).not.toHaveBeenCalled();
});

it("says something went wrong when creating fails without an API response", async () => {
	vi.mocked(createSheetTemplate).mockRejectedValue(new TypeError("Failed to fetch"));
	const user = await setup();

	await user.type(screen.getByRole("textbox", { name: "Name" }), "Fighter");
	// The list's system filter is a combobox too.
	await user.type(screen.getByPlaceholderText("Search systems"), "D&D");
	await user.click(await screen.findByRole("option", { name: "D&D" }));
	await user.click(create());

	expect(await screen.findByRole("alert")).toHaveTextContent(
		"Something went wrong. Please try again.",
	);
});
