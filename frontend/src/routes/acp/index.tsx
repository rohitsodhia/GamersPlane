import { createFileRoute } from "@tanstack/react-router";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";

export const Route = createFileRoute("/acp/")({
	head: () => pageTitle("Admin Control Panel"),
	component: RouteComponent,
});

function RouteComponent() {
	const hbMargined = useHbMargined<HTMLHeadingElement>();

	return (
		<div>
			<h2 className="headerbar" ref={hbMargined.ref}>
				Admin Control Panel
			</h2>
		</div>
	);
}
