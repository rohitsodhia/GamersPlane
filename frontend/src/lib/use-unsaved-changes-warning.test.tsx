import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useUnsavedChangesWarning } from "./use-unsaved-changes-warning";

function setup(isDirty: boolean) {
	let allowLeave = () => {};
	const rootRoute = createRootRoute();
	const indexRoute = createRoute({
		getParentRoute: () => rootRoute,
		path: "/",
		validateSearch: (search: Record<string, unknown>) => ({
			page: Number(search["page"] ?? 1),
		}),
		component: function Index() {
			const guard = useUnsavedChangesWarning(isDirty);
			allowLeave = guard.allowLeave;
			return (
				<>
					{guard.modal}
					<span>form page</span>
				</>
			);
		},
	});
	const otherRoute = createRoute({
		getParentRoute: () => rootRoute,
		path: "/other",
		component: () => <span>other page</span>,
	});
	const router = createRouter({
		routeTree: rootRoute.addChildren([indexRoute, otherRoute]),
		history: createMemoryHistory({ initialEntries: ["/"] }),
	});
	render(<RouterProvider router={router} />);
	return { router, allowLeave: () => allowLeave() };
}

describe("useUnsavedChangesWarning", () => {
	it("lets a clean form navigate away", async () => {
		const { router } = setup(false);
		await screen.findByText("form page");

		await act(() => router.navigate({ to: "/other" } as never));

		expect(await screen.findByText("other page")).toBeTruthy();
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it("asks before a dirty form navigates away, and Stay keeps the page", async () => {
		const { router } = setup(true);
		await screen.findByText("form page");

		act(() => {
			router.navigate({ to: "/other" } as never);
		});
		const dialog = await screen.findByRole("alertdialog");
		expect(dialog.textContent).toContain("Unsaved changes");

		await userEvent.click(screen.getByRole("button", { name: "Stay" }));

		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(router.state.location.pathname).toBe("/");
	});

	it("navigates once Leave without saving is chosen", async () => {
		const { router } = setup(true);
		await screen.findByText("form page");

		act(() => {
			router.navigate({ to: "/other" } as never);
		});
		await userEvent.click(
			await screen.findByRole("button", { name: "Leave without saving" }),
		);

		expect(await screen.findByText("other page")).toBeTruthy();
	});

	it("doesn't ask after allowLeave, as after a successful save", async () => {
		const { router, allowLeave } = setup(true);
		await screen.findByText("form page");

		allowLeave();
		await act(() => router.navigate({ to: "/other" } as never));

		expect(await screen.findByText("other page")).toBeTruthy();
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it("doesn't ask when only the search changes, as in thread pagination", async () => {
		const { router } = setup(true);
		await screen.findByText("form page");

		await act(() => router.navigate({ to: "/", search: { page: 2 } }));

		expect(router.state.location.search).toEqual({ page: 2 });
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});
});
