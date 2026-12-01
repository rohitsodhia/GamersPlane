import { createFileRoute } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { requireAcpPermission } from "#/lib/auth-route";
import { useHbMargined } from "#/lib/use-hb-margined";

export const Route = createFileRoute("/acp/systems/$systemId")({
	loader: requireAcpPermission("manage_systems"),
	component: RouteComponent,
});

function RouteComponent() {
	const { systemId } = Route.useParams();
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	return (
		<div>
			<h2 className="headerbar" ref={hbMargined.ref}>
				Edit System
			</h2>
			<div
				className="hb-margined"
				style={{ "--hb-margin": `${hbMargined.margin}px` } as CSSProperties}
			>
				<p>The form for editing {systemId} is coming soon.</p>
			</div>
		</div>
	);
}
