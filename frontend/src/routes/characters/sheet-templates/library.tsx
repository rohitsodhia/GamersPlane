import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { ListFilters, listFiltersSearchSchema } from "#/components/ListFilters";
import LoadingSpinner from "#/components/LoadingSpinner";
import Paginate from "#/components/Paginate";
import { requireAuth } from "#/lib/auth-route";
import { errorText } from "#/lib/error-text";
import { pageHead } from "#/lib/page-title";
import { useHbMargined } from "#/lib/use-hb-margined";
import {
	type GetSheetTemplateLibraryResponse,
	sheetTemplateLibraryQueryOptions,
	toggleSheetTemplateFavorite,
} from "#/queries/sheetTemplate";
import { systemsQueryOptions } from "#/queries/systems";
import styles from "../library.module.css";

export const Route = createFileRoute("/characters/sheet-templates/library")({
	head: () =>
		pageHead(
			"Character Sheet Template Library",
			"Character sheet templates for many RPG systems, shared by the Gamers' Plane community and ready to use in your games.",
		),
	beforeLoad: requireAuth,
	validateSearch: listFiltersSearchSchema.extend({
		page: z.number().optional(),
	}),
	// Only the systems list is loaded here (no loaderDeps on the filters) so
	// filter/page changes don't re-run the loader and flash the pending
	// component; LibraryResults' useQuery fetches them client-side instead.
	loader: async ({ context }) => {
		await context.queryClient.ensureQueryData(systemsQueryOptions({ basic: true }));
	},
	component: RouteComponent,
});

function RouteComponent() {
	const hbMargined = useHbMargined<HTMLHeadingElement>();
	return (
		<div>
			<div style={{ marginLeft: hbMargined.margin }}>
				<Link to="/characters/sheet-templates">Back to templates</Link>
			</div>
			<h1 className="headerbar" ref={hbMargined.ref}>
				Character Sheet Template Library
			</h1>
			<div style={{ marginInline: `${hbMargined.margin}px` }}>
				<ListFilters filters={["search", "systems"]} idPrefix="templates" />
				<LibraryResults />
			</div>
		</div>
	);
}

function LibraryResults() {
	const { page: urlPage, search, systems } = Route.useSearch();
	const page = urlPage ?? 1;

	const { data, isFetching, isError } = useQuery(
		sheetTemplateLibraryQueryOptions({ search, systems, page }),
	);
	const templates = data?.sheet_templates ?? [];

	// Write the server's answer into the cached lists in place rather than
	// invalidating: a refetch sets isFetching, which would swap the list for
	// the spinner.
	const queryClient = useQueryClient();
	const [actionError, setActionError] = useState<string | null>(null);
	const toggleFavoriteMutation = useMutation({
		mutationFn: toggleSheetTemplateFavorite,
		onMutate: () => setActionError(null),
		onError: (error) => setActionError(errorText(error)),
		onSuccess: ({ favorited }, templateId) => {
			queryClient.setQueriesData<GetSheetTemplateLibraryResponse>(
				{ queryKey: ["sheetTemplates", "library"] },
				(old) =>
					old && {
						...old,
						sheet_templates: old.sheet_templates.map((template) =>
							template.id === templateId ? { ...template, favorited } : template,
						),
					},
			);
		},
	});

	return (
		<div className={styles["library-results"]}>
			{actionError !== null && (
				<div className="banner error-banner sticky-banner" role="alert">
					{actionError}
				</div>
			)}
			{isFetching ? (
				<LoadingSpinner />
			) : isError ? (
				<div className="banner error-banner">
					Could not load the library. Please try again.
				</div>
			) : templates.length > 0 ? (
				<ul className={styles["library-list"]}>
					{templates.map((template) => (
						<li key={template.id}>
							<div className={styles.label}>
								<Link
									to="/characters/sheet-templates/$templateId"
									params={{ templateId: template.id }}
									search={{ from: "library" }}
								>
									{template.name}
								</Link>
							</div>
							<div className={styles["system-name"]}>{template.system.name}</div>
							<div className={styles.owner}>
								<Link
									to="/user/$userId"
									params={{ userId: template.creator.id }}
									className="username"
								>
									{template.creator.username}
								</Link>
							</div>
							<div className={styles.favorite}>
								<button
									type="button"
									disabled={
										toggleFavoriteMutation.isPending &&
										toggleFavoriteMutation.variables === template.id
									}
									onClick={() => toggleFavoriteMutation.mutate(template.id)}
								>
									{template.favorited ? (
										<img src="/images/icons/bookmark_on.png" alt="Favorited" />
									) : (
										<img src="/images/icons/bookmark_off.png" alt="Favorite" />
									)}
								</button>
							</div>
						</li>
					))}
				</ul>
			) : (
				<div className="empty-notice">No templates match your filters.</div>
			)}

			<div className={styles["library-pagination"]}>
				<Paginate numItems={data?.total ?? 0} current={page} onPageChange={() => {}} />
			</div>
		</div>
	);
}
