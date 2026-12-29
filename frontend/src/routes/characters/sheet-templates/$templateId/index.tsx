import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { redirectToLoginOnAuthFailure } from "#/lib/auth-route";
import { notFoundOnMissing, requirePositiveId } from "#/lib/not-found-route";
import { pageTitle } from "#/lib/page-title";
import { meQueryOptions } from "#/queries/me";
import { sheetTemplateQueryOptions } from "#/queries/sheetTemplate";
import { TemplateEditor } from "./-template-editor";

export const Route = createFileRoute("/characters/sheet-templates/$templateId/")({
	params: {
		parse: (params) => ({ templateId: Number(params.templateId) }),
	},
	// `from` records which list opened this template, for the back link: the router
	// has no reliable "previous page" (deep links, refreshes, and history
	// navigation bypass it).
	validateSearch: z.object({
		from: z.enum(["library"]).optional(),
	}),
	beforeLoad: ({ params }) => requirePositiveId(params.templateId),
	loader: async ({ context, params, location }) => {
		const template = await notFoundOnMissing(
			redirectToLoginOnAuthFailure(
				context.queryClient.ensureQueryData(
					sheetTemplateQueryOptions(params.templateId),
				),
				location,
			),
		);
		return { title: template.name };
	},
	head: ({ loaderData }) => pageTitle(loaderData?.title),
	component: RouteComponent,
});

function RouteComponent() {
	const { templateId } = Route.useParams();
	const { from } = Route.useSearch();
	const { data: template } = useSuspenseQuery(sheetTemplateQueryOptions(templateId));
	const { data: me } = useQuery(meQueryOptions);
	const isOwner = me !== undefined && me.id === template.creator.id;
	// Held back until `me` loads, so the owner doesn't see them flash.
	const isViewer = me !== undefined && !isOwner;

	// Remount the editor when switching templates so the code draft re-seeds from
	// the newly loaded layout.
	return (
		<TemplateEditor
			key={templateId}
			templateId={templateId}
			name={template.name}
			favorited={template.favorited ?? false}
			isViewer={isViewer}
			description={template.description}
			system={template.system}
			layout={template.layout}
			versionNumber={template.version_number}
			latestVersionNumber={template.latest_version_number}
			changelog={template.changelog}
			isDraft={template.is_draft}
			removedFields={template.removed_fields}
			status={template.status}
			isOwner={isOwner}
			from={from}
		/>
	);
}
