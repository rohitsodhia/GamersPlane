import { createFileRoute } from "@tanstack/react-router";
import { requireAcpPermission } from "#/lib/auth-route";
import { pageTitle } from "#/lib/page-title";
import { genresQueryOptions } from "#/queries/genres";
import { publishersQueryOptions } from "#/queries/publishers";
import { acpSystemsQueryOptions } from "#/queries/systems";
import { SystemForm } from "./-system-form";

export const Route = createFileRoute("/acp/systems/new")({
	head: () => pageTitle("ACP: New System"),
	loader: async ({ context }) => {
		await requireAcpPermission("manage_systems")({ context });
		await Promise.all([
			context.queryClient.ensureQueryData(acpSystemsQueryOptions),
			context.queryClient.ensureQueryData(publishersQueryOptions),
			context.queryClient.ensureQueryData(genresQueryOptions),
		]);
	},
	component: SystemForm,
});
