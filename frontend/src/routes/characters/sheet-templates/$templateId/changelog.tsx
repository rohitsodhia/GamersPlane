import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { isContentEmpty } from "#/components/Editor";
import { TiptapContent } from "#/components/TiptapContent";
import { redirectToLoginOnAuthFailure } from "#/lib/auth-route";
import { formatDate } from "#/lib/format-date";
import { notFoundOnMissing, requirePositiveId } from "#/lib/not-found-route";
import { pageTitle } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	sheetTemplateQueryOptions,
	sheetTemplateVersionsQueryOptions,
} from "#/queries/sheetTemplate";
import styles from "./changelog.module.css";

export const Route = createFileRoute(
	"/characters/sheet-templates/$templateId/changelog",
)({
	params: {
		parse: (params) => ({ templateId: Number(params.templateId) }),
	},
	beforeLoad: ({ params }) => requirePositiveId(params.templateId),
	loader: async ({ context, params, location }) => {
		const [template] = await notFoundOnMissing(
			redirectToLoginOnAuthFailure(
				Promise.all([
					context.queryClient.ensureQueryData(
						sheetTemplateQueryOptions(params.templateId),
					),
					context.queryClient.ensureQueryData(
						sheetTemplateVersionsQueryOptions(params.templateId),
					),
				]),
				location,
			),
		);
		return { title: `Change Log: ${template.name}` };
	},
	head: ({ loaderData }) => pageTitle(loaderData?.title),
	component: RouteComponent,
});

function RouteComponent() {
	const { templateId } = Route.useParams();
	const { data: template } = useSuspenseQuery(sheetTemplateQueryOptions(templateId));
	const { data: versions } = useSuspenseQuery(
		sheetTemplateVersionsQueryOptions(templateId),
	);
	const hbMargined = useHbMargined<HTMLHeadingElement>();

	return (
		<div>
			<div style={{ marginLeft: hbMargined.margin }}>
				<Link to="/characters/sheet-templates/$templateId" params={{ templateId }}>
					Back to {template.name}
				</Link>
			</div>
			<h1 className="headerbar" ref={hbMargined.ref}>
				{template.name} Change Log
			</h1>

			{versions.length === 0 ? (
				<p>No versions have been published yet.</p>
			) : (
				<ol className={styles["versions"]}>
					{versions.map((version, index) => (
						<li key={version.number} className={styles["version"]}>
							<div className={styles["version-meta"]}>
								<h2 className={styles["version-number"]}>v{version.number}</h2>
								<time dateTime={version.published_at}>
									{formatDate(version.published_at)}
								</time>
								{index === 0 ? (
									<span className={styles["current"]}>Current</span>
								) : null}
							</div>
							{version.changelog && !isContentEmpty(version.changelog) ? (
								<TiptapContent content={version.changelog} />
							) : (
								<p className={styles["no-notes"]}>No notes for this version.</p>
							)}
						</li>
					))}
				</ol>
			)}
		</div>
	);
}
