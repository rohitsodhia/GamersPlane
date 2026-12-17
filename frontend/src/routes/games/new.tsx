import { createFileRoute } from "@tanstack/react-router";
import { pageTitle } from "#/lib/page-title";
import { systemsQueryOptions } from "#/queries/systems";
import { GameForm } from "./-game-form";

export const Route = createFileRoute("/games/new")({
	head: () => pageTitle("New Game"),
	loader: async ({ context }) => {
		await context.queryClient.ensureQueryData(systemsQueryOptions({ basic: true }));
	},
	component: RouteComponent,
});

function RouteComponent() {
	return <GameForm title="New Game" />;
}
