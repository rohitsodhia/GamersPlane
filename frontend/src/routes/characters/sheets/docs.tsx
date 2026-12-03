import { createFileRoute } from "@tanstack/react-router";
import { useScrollToHash } from "#/lib/use-scroll-to-hash";
import { AuthoringGuide } from "./-docs/AuthoringGuide";
import guideSource from "./-docs/SHEET_AUTHORING.md?raw";

export const Route = createFileRoute("/characters/sheets/docs")({
	component: RouteComponent,
});

function RouteComponent() {
	useScrollToHash([]);
	return <AuthoringGuide source={guideSource} />;
}
