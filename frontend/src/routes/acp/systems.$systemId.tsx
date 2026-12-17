import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { requireAcpPermission } from "#/lib/auth-route";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import { genresQueryOptions } from "#/queries/genres";
import { publishersQueryOptions } from "#/queries/publishers";
import { acpSystemsQueryOptions } from "#/queries/systems";
import { SystemForm } from "./-system-form";

export const Route = createFileRoute("/acp/systems/$systemId")({
	loader: async ({ context, params }) => {
		await requireAcpPermission("manage_systems")({ context });
		const [systems] = await Promise.all([
			context.queryClient.ensureQueryData(acpSystemsQueryOptions),
			context.queryClient.ensureQueryData(publishersQueryOptions),
			context.queryClient.ensureQueryData(genresQueryOptions),
		]);
		const system = systems.find((s) => s.id === params.systemId);
		return { title: system ? `ACP: Edit System: ${system.name}` : "ACP: Systems" };
	},
	head: ({ loaderData }) => pageTitle(loaderData?.title),
	component: RouteComponent,
});

function RouteComponent() {
	const { systemId } = Route.useParams();
	const { data: systems } = useSuspenseQuery(acpSystemsQueryOptions);
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	const system = systems.find((s) => s.id === systemId);

	if (!system) {
		return (
			<div>
				<h2 className="headerbar" ref={hbMargined.ref}>
					System not found
				</h2>
				<div
					className="hb-margined"
					style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
				>
					<p>No system with the ID "{systemId}" exists.</p>
					<Link to="/acp/systems">&laquo; Back to systems</Link>
				</div>
			</div>
		);
	}

	return <SystemForm key={system.id} system={system} />;
}
