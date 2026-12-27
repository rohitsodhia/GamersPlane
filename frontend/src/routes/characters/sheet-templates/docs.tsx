import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "#/lib/page-title";
import { useScrollToHash } from "#/lib/use-scroll-to-hash";
import { AuthoringGuide } from "./-docs/AuthoringGuide";
import guideSource from "./-docs/TEMPLATE_AUTHORING.md?raw";

export const Route = createFileRoute("/characters/sheet-templates/docs")({
	head: () =>
		pageHead(
			"Character Sheet Template Authoring Guide",
			"For those who want more fine control, the docs on how to build a character sheet template for Gamers' Plane manually: the JSON layout, fields, formulas, and styling options.",
		),
	component: RouteComponent,
});

function RouteComponent() {
	useScrollToHash([]);
	return <AuthoringGuide source={guideSource} />;
}
